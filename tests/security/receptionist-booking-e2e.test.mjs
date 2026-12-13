// Synthetic end-to-end receptionist chain (#557): signed call event, qualify, availability, book, notify.
// Every provider is a mock. Fake numbers and secrets only.
// Run: node --test --experimental-transform-types tests/security/receptionist-booking-e2e.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreSendGate } from '../../server/modules/comms/presend-gate.ts';
import { createSuppressionList } from '../../server/modules/comms/suppression.ts';
import { createReplayGuard } from '../../server/middleware/webhook-replay.ts';
import {
  signTelephonyEvent,
  TELEPHONY_EVENT_ID_HEADER,
  TELEPHONY_SIGNATURE_HEADER,
  TELEPHONY_TIMESTAMP_HEADER,
} from '../../server/modules/comms/telephony-event-adapter.ts';
import { createBookingAgent, InMemoryBookingCalendar, InMemoryBookingStore } from '../../server/modules/booking-agent/index.ts';
import { createInMemoryHandoffStore } from '../../server/modules/comms/receptionist-rules.ts';
import { runReceptionistBooking } from '../../server/modules/comms/receptionist-booking-flow.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const SECRETS = { [A]: 'fake-secret-a-0001', [B]: 'fake-secret-b-0002' };
const CALLER = '+61400111222';
const NOW_SEC = 1_800_000_000;
const SLOT = '2026-12-01T09:00:00.000Z';

const consenting = {
  handles: { phone: CALLER },
  consents: [{ channel: 'sms', action: 'opt_in', at: '2026-01-01T00:00:00Z', source: 'contact' }],
  timezone: 'Australia/Melbourne',
};

function world(overrides = {}) {
  const suppression = createSuppressionList();
  const blocked = [];
  const gate = createPreSendGate({
    suppression,
    async loadContact(companyId, channel, address) {
      return address === CALLER ? consenting : null;
    },
    async loadQuietHours() {
      return null;
    },
    now: () => new Date('2026-11-02T03:00:00Z'),
    async recordBlocked(record) {
      blocked.push(record);
    },
  });
  const calendar = new InMemoryBookingCalendar();
  const store = new InMemoryBookingStore();
  const approvals = [];
  const booking = createBookingAgent({
    gate: {
      async gateAction(req) {
        approvals.push(req);
        return { status: 'approved', approval: { id: `ap-${approvals.length}` }, decision: 'auto', policyId: 'voice-confirmed' };
      },
    },
    calendar: overrides.calendar ?? calendar,
    store: overrides.store ?? store,
  });
  const sent = [];
  const guard = createReplayGuard({ now: () => NOW_SEC * 1000, windowMs: 5 * 60 * 1000, maxEntries: 1000 });
  const handoffs = createInMemoryHandoffStore();
  const deps = {
    telephony: { guard, secretFor: (t) => SECRETS[t] ?? null },
    mode: overrides.mode ?? (async () => 'connected'),
    services: async (companyId) => (companyId === A ? [{ id: 'svc-clean', name: 'End of lease clean' }] : []),
    availability: overrides.availability ?? (async () => [SLOT, '2026-12-01T11:00:00.000Z']),
    gate,
    booking,
    notify: overrides.notify ?? (async (m) => sent.push(m)),
    rules: { suppression, handoffs, now: () => new Date('2026-11-02T03:00:00Z') },
  };
  return { suppression, blocked, calendar, store, approvals, sent, handoffs, deps };
}

let seq = 0;
function call(body = {}, { route = A, signWith = SECRETS[A], eventId } = {}) {
  seq += 1;
  const rawBody = JSON.stringify({
    event: 'booking_requested',
    tenantId: A,
    callId: `call-${seq}`,
    serviceId: 'svc-clean',
    slotStartIso: SLOT,
    customerConfirmed: true,
    caller: { name: 'Sam Caller', email: 'sam@example.test', phone: CALLER, timezone: 'Australia/Melbourne' },
    ...body,
  });
  return {
    provider: 'voice-hosted',
    tenantId: route,
    rawBody,
    headers: {
      [TELEPHONY_TIMESTAMP_HEADER]: String(NOW_SEC),
      [TELEPHONY_EVENT_ID_HEADER]: eventId ?? `evt-${seq}`,
      [TELEPHONY_SIGNATURE_HEADER]: signTelephonyEvent(signWith, NOW_SEC, rawBody),
    },
  };
}

async function noBooking(w, companyId = A) {
  assert.deepEqual(await w.store.listBookings(companyId), [], 'no local booking record');
  assert.equal(w.calendar.calls.filter((c) => c.method === 'createBooking').length - w.calendar.calls.filter((c) => c.method === 'cancelBooking').length <= 0, true, 'no provider slot left held');
  assert.equal(w.sent.length, 0, 'no confirmation sent');
}

test('a confirmed call books once and sends one confirmation text', async () => {
  const w = world();
  const out = await runReceptionistBooking(call(), w.deps);
  assert.equal(out.status, 'booked');
  assert.equal(out.notified, true);
  const records = await w.store.listBookings(A);
  assert.equal(records.length, 1);
  assert.equal(records[0].uid, out.bookingUid);
  assert.equal(records[0].slot, SLOT);
  assert.equal(records[0].phone, CALLER);
  assert.equal(records[0].status, 'scheduled');
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0].to, CALLER);
  assert.equal(w.sent[0].companyId, A);
  assert.equal(w.sent[0].idempotencyKey, `booking-confirmation|${A}|${out.bookingUid}`);
  assert.equal(w.approvals[0].companyId, A);
});

test('a replayed event books nothing a second time', async () => {
  const w = world();
  const req = call();
  assert.equal((await runReceptionistBooking(req, w.deps)).status, 'booked');
  assert.deepEqual(await runReceptionistBooking(req, w.deps), { status: 'stopped', reason: 'replay', retryable: false });
  assert.equal((await w.store.listBookings(A)).length, 1);
  assert.equal(w.sent.length, 1);
});

test('wrong tenant: a body naming another company, or a signature from another company, books nothing', async () => {
  const w = world();
  assert.equal((await runReceptionistBooking(call({ tenantId: B }), w.deps)).reason, 'wrong_tenant');
  assert.equal((await runReceptionistBooking(call({}, { route: B }), w.deps)).reason, 'bad_signature');
  assert.equal((await runReceptionistBooking(call({}, { route: '33333333-3333-4333-8333-333333333333' }), w.deps)).reason, 'unknown_tenant');
  await noBooking(w);
  await noBooking(w, B);
});

test('a suppressed caller is not booked or texted', async () => {
  const w = world();
  w.suppression.suppress(A, { channel: 'sms', address: CALLER, reason: 'unsubscribed', actorId: 'test' });
  const out = await runReceptionistBooking(call(), w.deps);
  assert.deepEqual(out, { status: 'stopped', reason: 'suppressed', retryable: false });
  assert.equal(w.blocked.length, 1, 'the block is recorded');
  assert.equal(w.approvals.length, 0);
  await noBooking(w);
});

test('disconnected mode stops before any lookup or booking', async () => {
  const w = world({ mode: async () => 'disconnected' });
  assert.deepEqual(await runReceptionistBooking(call(), w.deps), { status: 'stopped', reason: 'disconnected', retryable: false });
  assert.equal(w.calendar.calls.length, 0);
  await noBooking(w);
});

test('qualify and availability: unknown service, taken slot or no confirmation books nothing', async () => {
  const w = world();
  assert.equal((await runReceptionistBooking(call({ serviceId: 'svc-roofing' }), w.deps)).reason, 'not_qualified');
  assert.equal((await runReceptionistBooking(call({ slotStartIso: '2026-12-01T03:00:00.000Z' }), w.deps)).reason, 'slot_unavailable');
  assert.equal((await runReceptionistBooking(call({ customerConfirmed: false }), w.deps)).reason, 'not_confirmed');
  assert.equal((await runReceptionistBooking(call({ caller: { name: 'x' } }), w.deps)).reason, 'invalid_body');
  await noBooking(w);
});

test('provider failure mid-flow: the availability lookup fails, nothing is booked and a retry is taken', async () => {
  let fail = true;
  const w = world({ availability: async () => { if (fail) throw new Error('provider down'); return [SLOT]; } });
  const req = call();
  assert.deepEqual(await runReceptionistBooking(req, w.deps), { status: 'stopped', reason: 'provider_failed', retryable: true });
  await noBooking(w);
  fail = false;
  assert.equal((await runReceptionistBooking(req, w.deps)).status, 'booked', 'the same event is accepted on retry');
});

test('provider failure mid-flow: the calendar throws, nothing is booked', async () => {
  const calendar = new InMemoryBookingCalendar();
  calendar.createBooking = async () => { throw new Error('calendar down'); };
  const w = world({ calendar });
  assert.equal((await runReceptionistBooking(call(), w.deps)).reason, 'booking_failed');
  await noBooking(w);
});

test('provider failure mid-flow: the local record fails after the provider booked, so the provider slot is released', async () => {
  const calendar = new InMemoryBookingCalendar();
  const store = new InMemoryBookingStore();
  store.recordBooking = async () => { throw new Error('db down'); };
  const w = world({ calendar, store });
  assert.equal((await runReceptionistBooking(call(), w.deps)).reason, 'booking_failed');
  assert.deepEqual(calendar.calls.map((c) => c.method), ['createBooking', 'cancelBooking']);
  assert.equal(w.sent.length, 0);
  // The released slot can be booked again.
  const again = world({ calendar });
  assert.equal((await runReceptionistBooking(call(), again.deps)).status, 'booked');
});

test('a confirmation that fails to send keeps the booking and reports it as not notified', async () => {
  const w = world({ notify: async () => { throw new Error('sms provider down'); } });
  const out = await runReceptionistBooking(call(), w.deps);
  assert.equal(out.status, 'booked');
  assert.equal(out.notified, false);
  assert.equal((await w.store.listBookings(A)).length, 1);
});

test('a call already handed to a person books nothing', async () => {
  const w = world();
  const req = call();
  const callId = JSON.parse(req.rawBody).callId;
  await w.handoffs.open(A, callId, 'person_requested', new Date());
  assert.equal((await runReceptionistBooking(req, w.deps)).reason, 'handed_off');
  await noBooking(w);
});
