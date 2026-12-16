/** Signed receptionist binding to the one canonical booking writer. No second calendar/store. */
import { createHash } from 'node:crypto';
import type { BookingGate, BookingOutcome } from '../booking-agent/types.ts';
import type { BookingService } from '../chatbot/bookings/booking-service.ts';

export interface ReceptionistServiceBinding {
  companyId: string;
  serviceId: string;
  calendarId: string;
  durationMinutes: number;
}

export interface ConfirmedCallBooking {
  companyId: string;
  provider: string;
  callId: string;
  serviceId: string;
  slotStartIso: string;
  caller: { name: string; email: string; phone: string; timezone: string };
}

export interface CanonicalReceptionistBooking {
  book(input: ConfirmedCallBooking): Promise<BookingOutcome>;
}

export interface CanonicalReceptionistDeps {
  bookings: Pick<BookingService, 'book'>;
  gate: BookingGate;
  /** Server-owned lookup, scoped to an active service and its configured calendar. Never use a caller-selected binding. */
  resolveService(companyId: string, serviceId: string): Promise<ReceptionistServiceBinding | null>;
  /** Fresh contact/handoff authorization, checked again after approval and before the write. */
  authorize(input: ConfirmedCallBooking): Promise<boolean>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PROVIDER = /^[A-Za-z0-9._-]{1,128}$/;
const CALL = /^[A-Za-z0-9._:-]{1,255}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const failed = (): BookingOutcome => ({ outcome: 'failed', message: 'Booking could not be confirmed; reconcile before retrying.' });

/** One confirmed booking per provider call. A changed service/slot cannot reuse the same canonical request key. */
export function createCanonicalReceptionistBooking(deps: CanonicalReceptionistDeps): CanonicalReceptionistBooking {
  if (!deps || typeof deps.resolveService !== 'function' || typeof deps.bookings?.book !== 'function' ||
      typeof deps.gate?.gateAction !== 'function' || typeof deps.authorize !== 'function') {
    throw new TypeError('Canonical receptionist booking dependencies required');
  }
  return {
    async book(input) {
      if (!UUID.test(input.companyId) || !UUID.test(input.serviceId) || !PROVIDER.test(input.provider) ||
          !CALL.test(input.callId) || !ISO.test(input.slotStartIso)) return failed();
      const start = Date.parse(input.slotStartIso);
      if (!Number.isFinite(start)) return failed();
      const scope = input.companyId;
      const binding = await deps.resolveService(scope, input.serviceId);
      if (!binding || binding.companyId !== scope || binding.serviceId !== input.serviceId ||
          !UUID.test(binding.calendarId) || !Number.isInteger(binding.durationMinutes) ||
          binding.durationMinutes < 5 || binding.durationMinutes > 480) return failed();
      const key = 'voice_' + createHash('sha256').update(JSON.stringify([scope, input.provider, input.callId])).digest('hex');
      const payload = Object.freeze({
        calendar_id: binding.calendarId,
        service_id: binding.serviceId,
        starts_at: new Date(start).toISOString(),
        ends_at: new Date(start + binding.durationMinutes * 60_000).toISOString(),
        customer_name: input.caller.name,
        customer_email: input.caller.email,
        customer_phone: input.caller.phone,
      });
      const approval = await deps.gate.gateAction({
        companyId: scope, requestedBy: null, agentId: 'receptionist', action: 'create_booking',
        params: { ...payload, idempotencyKey: key },
        context: { source: 'signed-receptionist' }, urgency: 'normal', ttlMs: 15 * 60_000,
      });
      if (approval?.status !== 'approved') return {
        outcome: 'refused', reason: approval?.status === 'pending' ? 'awaiting_approval' : 'gate_denied',
        message: 'Booking was not approved.',
      };
      // No caller-supplied price. BookingService validates active catalogue, duration, capacity and price;
      // its atomic request ledger is the booking effect authority, including retries after uncertain responses.
      if (await deps.authorize(input) !== true) return { outcome: 'refused', reason: 'gate_denied', message: 'Booking authorization changed.' };
      const record = await deps.bookings.book(scope, payload, { actor: 'receptionist', idempotencyKey: key });
      if (record.companyId !== scope || record.calendarId !== payload.calendar_id ||
          record.serviceId !== payload.service_id || record.status !== 'confirmed' ||
          record.startsAt.toISOString() !== payload.starts_at || record.endsAt.toISOString() !== payload.ends_at ||
          !Number.isInteger(record.serviceVersion) || (record.serviceVersion ?? 0) < 1 ||
          !Number.isSafeInteger(record.priceCents) || (record.priceCents ?? -1) < 0 ||
          typeof record.currency !== 'string' || !/^[A-Z]{3}$/.test(record.currency) ||
          typeof record.id !== 'string' || !record.id) return failed();
      return { outcome: 'executed', bookingUid: record.id, message: 'Booking confirmed.' };
    },
  };
}
