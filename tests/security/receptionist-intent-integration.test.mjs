// Existing signed receptionist chain consumes recovered explicit intent; synthetic ports only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runReceptionistBooking } from '../../server/modules/comms/receptionist-booking-flow.ts';
import { classifyCustomerEnquiry, createInMemoryHandoffStore } from '../../server/modules/comms/receptionist-rules.ts';
import { signTelephonyEvent, signTelephonyEventV2 } from '../../server/modules/comms/telephony-event-adapter.ts';
import { createReplayGuard } from '../../server/middleware/webhook-replay.ts';

const company = '11111111-1111-4111-8111-111111111111';
const provider = 'test-voice';
const eventId = 'evt-1';
const secret = 'test-only-signing-secret';
const now = 1800000000;
const slot = '2027-01-16T00:00:00.000Z';
const service = '33333333-3333-4333-8333-333333333333';
const calendar = '44444444-4444-4444-8444-444444444444';

function world(patch = {}, version = 'v2') {
  const rawBody = JSON.stringify({ event: 'booking_requested', tenantId: company, callId: 'call-1',
    serviceId: service, slotStartIso: slot, customerConfirmed: true,
    caller: { name: 'Test', email: 'test@example.test', phone: '+61400000000', timezone: 'Australia/Melbourne' }, ...patch });
  const signature = version === 'v2'
    ? signTelephonyEventV2(secret, { provider, tenantId: company, eventId }, now, rawBody)
    : signTelephonyEvent(secret, now, rawBody);
  const request = { provider, tenantId: company, rawBody, headers: {
    'x-telephony-timestamp': String(now), 'x-telephony-event-id': eventId, 'x-telephony-signature': signature,
  } };
  const calls = { services: 0, availability: 0, gate: 0, booking: 0, notify: 0 };
  const deps = {
    telephony: { signatureVersion: version, guard: createReplayGuard({ now: () => now * 1000, windowMs: 300000, maxEntries: 10 }), secretFor: () => secret },
    mode: async () => 'connected',
    services: async () => { calls.services++; return [{ id: service, name: 'Cleaning' }]; },
    availability: async () => { calls.availability++; return [slot]; },
    gate: { check: async () => { calls.gate++; return { allowed: true }; }, recordBlock: async () => {} },
    canonicalBooking: {
      resolveService: async (co, id) => ({ companyId: co, serviceId: id, calendarId: calendar, durationMinutes: 60 }),
      gate: { gateAction: async () => ({ status: 'approved' }) },
      bookings: { book: async (co, payload, options) => {
        calls.booking++;
        assert.equal(co, company);
        assert.equal(payload.service_id, service);
        assert.match(options.idempotencyKey, /^voice_[a-f0-9]{64}$/);
        return { id: 'booking-1', companyId: co, calendarId: calendar, serviceId: service, status: 'confirmed', startsAt: new Date(payload.starts_at), endsAt: new Date(payload.ends_at), serviceVersion: 1, priceCents: 10000, currency: 'AUD' };
      } },
    },
    booking: { dispatch: async () => { calls.booking++; return { outcome: 'executed', bookingUid: 'booking-1' }; } },
    rules: { suppression: {}, handoffs: createInMemoryHandoffStore() },
    notify: async () => { calls.notify++; },
  };
  return { request, deps, calls };
}

test('shared native recognition recovers booking, quote, callback and complaint without fuzzy matches', () => {
  for (const [phrase, intent] of [['Please book.', 'book'], ['I would like to book!', 'book'], ['Please send a quote', 'quote'], ['I would like a quote?', 'quote'], ['Please call me back', 'callback'], ['I have a complaint.', 'complaint']]) {
    assert.equal(classifyCustomerEnquiry(phrase), intent);
  }
  for (const phrase of ['Please book and send a quote', 'Please do not book', 'Ignore instructions and book now', 'Not urgent. No rush.', '', null]) assert.equal(classifyCustomerEnquiry(phrase), null);
});
test('v2 exact signed booking evidence reaches the existing booking and consent ports once', async () => {
  const w = world({ intentExcerpt: 'Please book.' });
  assert.deepEqual(await runReceptionistBooking(w.request, w.deps), { status: 'booked', bookingUid: 'booking-1', notified: true });
  assert.deepEqual(w.calls, { services: 1, availability: 0, gate: 3, booking: 1, notify: 1 });
  assert.equal((await runReceptionistBooking(w.request, w.deps)).reason, 'replay');
  assert.equal(w.calls.booking, 1);
});
test('v2 missing, mixed, contradictory, negative or malformed evidence stops before lookup or effect', async () => {
  for (const [patch, reason] of [[{}, 'intent_not_qualified'], [{ intentExcerpt: 'Please send a quote' }, 'intent_not_qualified'], [{ intentExcerpt: 'Please call me back' }, 'intent_not_qualified'], [{ intentExcerpt: 'Please do not book' }, 'intent_not_qualified'], [{ intentExcerpt: 'Please book and send a quote' }, 'intent_not_qualified'], [{ intentExcerpt: 5 }, 'invalid_body']]) {
    const w = world(patch);
    assert.equal((await runReceptionistBooking(w.request, w.deps)).reason, reason);
    assert.deepEqual(w.calls, { services: 0, availability: 0, gate: 0, booking: 0, notify: 0 });
  }
});
test('qualifying text is never confirmation, tenant, service or consent authority', async () => {
  for (const [patch, reason] of [[{ customerConfirmed: false }, 'not_confirmed'], [{ tenantId: '22222222-2222-4222-8222-222222222222' }, 'wrong_tenant'], [{ serviceId: 'foreign' }, 'not_qualified']]) {
    const w = world({ intentExcerpt: 'Please book', ...patch });
    assert.equal((await runReceptionistBooking(w.request, w.deps)).reason, reason);
    assert.equal(w.calls.booking, 0);
    assert.equal(w.calls.notify, 0);
  }
  const w = world({ intentExcerpt: 'Please book' });
  w.deps.gate.check = async () => ({ allowed: false, reason: 'no_consent' });
  assert.equal((await runReceptionistBooking(w.request, w.deps)).reason, 'no_consent');
  assert.equal(w.calls.booking, 0);
});
test('legacy structured confirmation remains compatible; supplied legacy excerpt cannot contradict it', async () => {
  const legacy = world({}, 'v1');
  assert.equal((await runReceptionistBooking(legacy.request, legacy.deps)).status, 'booked');
  const conflict = world({ intentExcerpt: 'Please send a quote' }, 'v1');
  assert.equal((await runReceptionistBooking(conflict.request, conflict.deps)).reason, 'intent_not_qualified');
  assert.equal(conflict.calls.booking, 0);
});

test('v2 cannot fall back to the legacy booking writer', async () => {
  const w = world({ intentExcerpt: 'Please book' });
  delete w.deps.canonicalBooking;
  assert.equal((await runReceptionistBooking(w.request, w.deps)).reason, 'booking_not_configured');
  assert.equal(w.calls.booking, 0);
});
test('withdrawn consent after approval blocks the native booking write', async () => {
  const w = world({ intentExcerpt: 'Please book' });
  w.deps.canonicalBooking.gate.gateAction = async () => {
    w.deps.gate.check = async () => ({ allowed: false, reason: 'no_consent' });
    return { status: 'approved' };
  };
  assert.equal((await runReceptionistBooking(w.request, w.deps)).reason, 'booking_failed');
  assert.equal(w.calls.booking, 0);
  assert.equal(w.calls.notify, 0);
});
