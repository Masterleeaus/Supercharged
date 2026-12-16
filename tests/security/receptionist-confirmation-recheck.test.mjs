// Actual receptionist chain with fake provider, booking and consent ports; no live effects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runReceptionistBooking } from '../../server/modules/comms/receptionist-booking-flow.ts';
import { signTelephonyEvent } from '../../server/modules/comms/telephony-event-adapter.ts';
import { createInMemoryHandoffStore } from '../../server/modules/comms/receptionist-rules.ts';
import { createReplayGuard } from '../../server/middleware/webhook-replay.ts';

const company = '11111111-1111-4111-8111-111111111111';
const secret = 'test-only-signing-secret';
const now = 1800000000;
const slot = '2027-01-16T00:00:00.000Z';
function world(change = 'none') {
  const rawBody = JSON.stringify({ event: 'booking_requested', tenantId: company, callId: 'call-1', serviceId: 'svc-1', slotStartIso: slot, customerConfirmed: true, caller: { name: 'Test', email: 'test@example.test', phone: '+61400000000', timezone: 'Australia/Melbourne' } });
  const request = { provider: 'test-voice', tenantId: company, rawBody, headers: { 'x-telephony-timestamp': String(now), 'x-telephony-event-id': 'evt-1', 'x-telephony-signature': signTelephonyEvent(secret, now, rawBody) } };
  const guard = createReplayGuard({ now: () => now * 1000, windowMs: 300000, maxEntries: 10 });
  const handoffs = createInMemoryHandoffStore();
  const counts = { bookings: 0, sends: 0, checks: 0, blocks: 0 };
  const audit = [], sent = [];
  const deps = {
    telephony: { guard, secretFor: () => secret },
    mode: async () => 'connected',
    services: async () => [{ id: 'svc-1' }],
    availability: async () => [slot],
    gate: {
      async check() {
        counts.checks++;
        if (!counts.bookings) return { allowed: true };
        if (change === 'check-failed') throw new Error('consent unavailable');
        if (change === 'opt-out' || change === 'audit-failed') return { allowed: false, reason: 'opted_out' };
        return { allowed: true };
      },
      async recordBlock(input, reason) {
        counts.blocks++;
        audit.push({ input, reason });
        if (change === 'audit-failed') throw new Error('audit unavailable');
      },
    },
    booking: {
      async dispatch() {
        counts.bookings++;
        if (change === 'handoff') await handoffs.open(company, 'call-1', 'person_requested', new Date());
        if (change === 'handoff-check-failed') handoffs.findOpen = async () => { throw new Error('store unavailable'); };
        return { outcome: 'executed', bookingUid: 'booking-1' };
      },
    },
    rules: { handoffs, suppression: {} },
    async notify(message) {
      counts.sends++;
      sent.push(message);
    },
  };
  return { request, deps, counts, audit, sent };
}

for (const change of ['opt-out', 'audit-failed', 'check-failed', 'handoff', 'handoff-check-failed', 'none']) {
  test('committed booking: ' + change, async () => {
    const w = world(change);
    assert.deepEqual(await runReceptionistBooking(w.request, w.deps), { status: 'booked', bookingUid: 'booking-1', notified: change === 'none' });
    assert.equal(w.counts.checks, 2);
    assert.equal(w.counts.sends, change === 'none' ? 1 : 0);
    assert.equal(w.counts.blocks, ['opt-out', 'audit-failed'].includes(change) ? 1 : 0);
    if (w.audit.length) assert.deepEqual(w.audit, [{ input: { companyId: company, channel: 'sms', surface: 'inbox', actorId: 'receptionist' }, reason: 'opted_out' }]);
    if (change === 'none') {
      assert.equal(w.sent[0].companyId, company);
      assert.equal(w.sent[0].idempotencyKey, 'booking-confirmation|' + company + '|booking-1');
    }
    assert.deepEqual(await runReceptionistBooking(w.request, w.deps), { status: 'stopped', reason: 'replay', retryable: false });
    assert.equal(w.counts.bookings, 1);
  });
}
