/**
 * Receptionist call-to-booking chain (issue #557, child of #325).
 *
 * One signed telephony event goes through: verify the signature and replay window, check the company is in
 * connected mode, qualify the caller, look up availability, check the confirmation text may be sent, book
 * through the booking agent, then send the confirmation. Every provider is a port, so the whole chain runs
 * against mocks in tests.
 *
 * Safety rules:
 * - Everything that can stop the booking is checked before the booking is made, including whether the
 *   confirmation may be sent. A suppressed or opted-out caller gets no automated booking.
 * - A provider failure during booking leaves no half booking: the booking agent releases a provider slot it
 *   could not record locally, and the event is forgotten by the replay guard so the provider's retry is taken.
 * - A confirmation that fails to send does not undo the booking; it is reported as not notified so the
 *   outbox can retry it with the same idempotency key, subject to fresh consent and handoff checks.
 */
import { decideCallFlow, type ReceptionistRuleDeps } from './telephony-call-flow.ts';
import { automatedReplyAllowed, classifyCustomerEnquiry } from './receptionist-rules.ts';
import type { PreSendBlockReason, PreSendDecision, PreSendGate } from './presend-gate.ts';
import { processTelephonyEvent, type TelephonyAdapterDeps, type TelephonyRefusal } from './telephony-event-adapter.ts';
import type { BookingAgent } from '../booking-agent/dispatcher.ts';
import { createCanonicalReceptionistBooking, type CanonicalReceptionistDeps } from './canonical-receptionist-booking.ts';

export type DeskMode = 'connected' | 'disconnected';

export interface ReceptionistBookingRequest {
  provider: string;
  /** Company the route resolved. Never taken from the body. */
  tenantId: string;
  headers: Record<string, string | string[] | undefined>;
  rawBody: string;
}

export interface BookingConfirmation {
  companyId: string;
  channel: 'sms';
  to: string;
  text: string;
  idempotencyKey: string;
}

export interface ReceptionistBookingDeps {
  telephony: TelephonyAdapterDeps;
  /** The company's desk mode. Only 'connected' can book through Scheduled. */
  mode: (companyId: string) => Promise<DeskMode>;
  /** Services this company takes bookings for. */
  services: (companyId: string) => Promise<ReadonlyArray<{ id: string; name: string }>>;
  /** Free start times (ISO 8601) for a service. */
  availability: (companyId: string, serviceId: string) => Promise<readonly string[]>;
  gate: PreSendGate;
  /** Legacy v1 only. Signed v2 must use the canonical service-bound writer. */
  booking?: BookingAgent;
  canonicalBooking?: Omit<CanonicalReceptionistDeps, 'authorize'>;
  notify: (message: BookingConfirmation) => Promise<void>;
  rules?: ReceptionistRuleDeps;
}

export type StopReason =
  | TelephonyRefusal
  | 'invalid_body'
  | 'wrong_tenant'
  | 'disconnected'
  | 'not_qualified'
  | 'intent_not_qualified'
  | 'slot_unavailable'
  | 'not_confirmed'
  | 'handed_off'
  | 'booking_failed'
  | 'booking_not_configured'
  | 'provider_failed'
  | PreSendBlockReason;

export type ReceptionistBookingOutcome =
  | { status: 'booked'; bookingUid: string; notified: boolean }
  | { status: 'stopped'; reason: StopReason; retryable: boolean };

interface CallBody {
  tenantId: string;
  callId: string;
  serviceId: string;
  slotStartIso: string;
  customerConfirmed: boolean;
  /** The provider's signed, explicit customer utterance; required for the v2 intent path. */
  intentExcerpt: string | null;
  caller: { name: string; email: string; phone: string; timezone: string };
}

function parseBody(raw: string): CallBody | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const c = v.caller as Record<string, unknown> | undefined;
  const str = (x: unknown) => typeof x === 'string' && x.length > 0 && x.length <= 255;
  if (v.event !== 'booking_requested') return null;
  if (Object.hasOwn(v, 'intentExcerpt') && (typeof v.intentExcerpt !== 'string' || v.intentExcerpt.length > 256 || !v.intentExcerpt.trim())) return null;
  if (![v.tenantId, v.callId, v.serviceId, v.slotStartIso].every(str)) return null;
  if (!c || typeof c !== 'object' || ![c.name, c.email, c.phone, c.timezone].every(str)) return null;
  return {
    tenantId: v.tenantId as string,
    callId: v.callId as string,
    serviceId: v.serviceId as string,
    slotStartIso: v.slotStartIso as string,
    customerConfirmed: v.customerConfirmed === true,
    intentExcerpt: typeof v.intentExcerpt === 'string' ? v.intentExcerpt : null,
    caller: { name: c.name as string, email: c.email as string, phone: c.phone as string, timezone: c.timezone as string },
  };
}

class ProviderFailure extends Error {}

const stop = (reason: StopReason, retryable = false): ReceptionistBookingOutcome => ({ status: 'stopped', reason, retryable });

export async function runReceptionistBooking(
  request: ReceptionistBookingRequest,
  deps: ReceptionistBookingDeps,
): Promise<ReceptionistBookingOutcome> {
  const tenantId = request.tenantId;
  let processed;
  try {
    processed = await processTelephonyEvent(
      { provider: request.provider, tenantId, headers: request.headers, rawBody: request.rawBody },
      deps.telephony,
      () => handle(),
    );
  } catch (err) {
    // The replay guard forgot the event, so the provider's retry will be taken.
    if (err instanceof ProviderFailure) return stop('provider_failed', true);
    throw err;
  }
  if (processed.accepted === false) return stop(processed.reason);
  return processed.result;

  async function handle(): Promise<ReceptionistBookingOutcome> {
    const body = parseBody(request.rawBody);
    if (!body) return stop('invalid_body');
    if (body.tenantId !== tenantId) return stop('wrong_tenant');
    // Signed intent evidence cannot contradict the structured booking request. A v2 provider
    // must supply that evidence; legacy confirmed structured calls remain compatible.
    if ((deps.telephony.signatureVersion === 'v2' || body.intentExcerpt !== null) &&
        classifyCustomerEnquiry(body.intentExcerpt) !== 'book') return stop('intent_not_qualified');

    let mode: DeskMode;
    try {
      mode = await deps.mode(tenantId);
    } catch {
      throw new ProviderFailure('mode');
    }
    if (mode !== 'connected') return stop('disconnected');

    const canonical = deps.telephony.signatureVersion === 'v2';
    if (canonical ? !deps.canonicalBooking || !deps.rules : !deps.booking) return stop('booking_not_configured');
    let services: ReadonlyArray<{ id: string }>;
    let free: readonly string[] = [];
    try {
      services = await deps.services(tenantId);
      if (!services.some((s) => s.id === body.serviceId)) return stop('not_qualified');
      // The canonical writer checks availability atomically. A preflight free-slot read
      // would incorrectly reject a replay after the first booking committed.
      if (!canonical) free = await deps.availability(tenantId, body.serviceId);
    } catch {
      throw new ProviderFailure('lookup');
    }
    if (!canonical && !free.includes(body.slotStartIso)) return stop('slot_unavailable');
    if (!body.customerConfirmed) return stop('not_confirmed');

    // Checked before booking, so a caller who may not be texted is never booked by automation.
    const confirmationCheck = {
      companyId: tenantId,
      channel: 'sms',
      address: body.caller.phone,
      surface: 'inbox',
      actorId: 'receptionist',
    } as const;
    const send = await deps.gate.check(confirmationCheck);
    if (!send.allowed) {
      const reason = (send as Extract<PreSendDecision, { allowed: false }>).reason;
      await deps.gate.recordBlock({ companyId: tenantId, channel: 'sms', surface: 'inbox', actorId: 'receptionist' }, reason);
      return stop(reason);
    }

    let bookingUid: string | null = null;
    let bookingFailed = false;
    const flow = await decideCallFlow(
      {
        routeTenantId: tenantId,
        eventTenantId: body.tenantId,
        event: 'booking_requested',
        callerPhone: body.caller.phone,
        customerConfirmed: true,
        booking: { serviceId: body.serviceId, slotStartIso: body.slotStartIso },
        humanAvailable: false,
        actorId: 'receptionist',
        threadId: body.callId,
      },
      {
        gate: deps.gate,
        rules: deps.rules,
        handoffToScheduled: async () => {
          let outcome;
          try {
            if (canonical) {
              const booking = createCanonicalReceptionistBooking({
                ...deps.canonicalBooking!,
                authorize: async () => {
                  const current = await deps.gate.check(confirmationCheck);
                  if (current.allowed !== true) {
                    if (current.allowed === false) await deps.gate.recordBlock({ companyId: tenantId, channel: 'sms', surface: 'inbox', actorId: 'receptionist' }, current.reason);
                    return false;
                  }
                  return (await automatedReplyAllowed(deps.rules!.handoffs, tenantId, body.callId)).allowed;
                },
              });
              outcome = await booking.book({ companyId: tenantId, provider: request.provider, callId: body.callId,
                serviceId: body.serviceId, slotStartIso: body.slotStartIso, caller: body.caller });
            } else outcome = await deps.booking!.dispatch({ companyId: tenantId, requestedBy: null, agentId: 'receptionist' }, 'create_booking', {
              slot: body.slotStartIso,
              name: body.caller.name,
              email: body.caller.email,
              timezone: body.caller.timezone,
              phone: body.caller.phone,
            });
          } catch {
            throw new ProviderFailure('booking');
          }
          if (outcome.outcome === 'executed' && outcome.bookingUid) bookingUid = outcome.bookingUid;
          else bookingFailed = true;
          return { receiptId: bookingUid ?? 'none' };
        },
      },
    );
    if (flow.ok === false) return stop(flow.reason === 'handed_off' ? 'handed_off' : 'wrong_tenant');
    if (bookingFailed || !bookingUid) return stop('booking_failed');

    const uid: string = bookingUid;
    try {
      // Booking may have taken time. Recheck consent and human takeover before contact.
      // A late refusal or failed check must not forget the event or undo the committed booking.
      const currentSend = await deps.gate.check(confirmationCheck);
      if (currentSend.allowed !== true) {
        if (currentSend.allowed === false) await deps.gate.recordBlock({ companyId: tenantId, channel: 'sms', surface: 'inbox', actorId: 'receptionist' }, currentSend.reason);
        return { status: 'booked', bookingUid: uid, notified: false };
      }
      if (deps.rules && !(await automatedReplyAllowed(deps.rules.handoffs, tenantId, body.callId)).allowed) {
        return { status: 'booked', bookingUid: uid, notified: false };
      }
      await deps.notify({
        companyId: tenantId,
        channel: 'sms',
        to: body.caller.phone,
        text: `You're booked in for ${body.slotStartIso}. Reply STOP to opt out.`,
        idempotencyKey: `booking-confirmation|${tenantId}|${uid}`,
      });
      return { status: 'booked', bookingUid: uid, notified: true };
    } catch {
      return { status: 'booked', bookingUid: uid, notified: false };
    }
  }
}
