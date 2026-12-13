// Receptionist consent, opt-out and human handoff rules (#556). Fake numbers, in-memory ports only.
// Run: node --test --experimental-transform-types tests/security/receptionist-rules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreSendGate } from '../../server/modules/comms/presend-gate.ts';
import { createSuppressionList } from '../../server/modules/comms/suppression.ts';
import { decideCallFlow } from '../../server/modules/comms/telephony-call-flow.ts';
import { applyInboundKeyword } from '../../server/modules/inbox/inbound-optout.ts';
import {
  PHONE_KEYED_CHANNELS,
  automatedReplyAllowed,
  classifyEscalation,
  createInMemoryHandoffStore,
  recordPhoneOptOut,
} from '../../server/modules/comms/receptionist-rules.ts';

const TENANT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const CALLER = '+61400111222';
const NOW = new Date('2026-11-02T03:00:00Z');

const consenting = {
  handles: { phone: CALLER },
  consents: ['sms', 'whatsapp', 'phone'].map((channel) => ({ channel, action: 'opt_in', at: '2026-01-01T00:00:00Z', source: 'contact' })),
  timezone: 'Australia/Melbourne',
};

function world() {
  const suppression = createSuppressionList();
  const blocked = [];
  const gate = createPreSendGate({
    suppression,
    async loadContact(companyId, channel, address) {
      return companyId === TENANT && address === CALLER ? consenting : null;
    },
    async loadQuietHours() {
      return null;
    },
    now: () => NOW,
    async recordBlocked(record) {
      blocked.push(record);
    },
  });
  const handoffs = createInMemoryHandoffStore();
  const bookings = [];
  const deps = {
    gate,
    handoffToScheduled: async (req) => {
      bookings.push(req);
      return { receiptId: `rcpt-${bookings.length}` };
    },
    rules: { suppression, handoffs, now: () => NOW },
  };
  return { suppression, gate, handoffs, bookings, blocked, deps };
}

function input(overrides = {}) {
  return {
    routeTenantId: TENANT,
    eventTenantId: TENANT,
    event: 'call_missed',
    callerPhone: CALLER,
    humanAvailable: false,
    actorId: 'system',
    threadId: 'call-1',
    ...overrides,
  };
}

async function sendAllowed(gate, channel, companyId = TENANT) {
  const d = await gate.check({ companyId, channel, address: CALLER, surface: 'inbox', actorId: 'system' });
  return d.allowed;
}

test('an opt-out said on a call blocks automated contact on sms, whatsapp and phone, and ends the call', async () => {
  const w = world();
  for (const ch of PHONE_KEYED_CHANNELS) assert.equal(await sendAllowed(w.gate, ch), true, `${ch} allowed before`);
  const out = await decideCallFlow(input({ event: 'opt_out_requested' }), w.deps);
  assert.equal(out.ok, true);
  assert.deepEqual(out.actions.map((a) => a.type), ['record_opt_out', 'end_automated_call']);
  for (const ch of PHONE_KEYED_CHANNELS) assert.equal(await sendAllowed(w.gate, ch), false, `${ch} blocked after`);
  const missed = await decideCallFlow(input({ event: 'call_missed', threadId: 'call-2' }), w.deps);
  assert.ok(!missed.actions.some((a) => a.type === 'queue_callback'), 'no callback after an opt-out');
  assert.equal(missed.blocked, 'suppressed');
});

test('an opt-out for one company leaves another company untouched', async () => {
  const w = world();
  await decideCallFlow(input({ event: 'opt_out_requested' }), w.deps);
  for (const ch of PHONE_KEYED_CHANNELS) assert.equal(w.suppression.isSuppressed(OTHER, { channel: ch, address: CALLER }), false);
});

test('a STOP by SMS covers whatsapp and phone too', async () => {
  const w = world();
  const replies = [];
  const out = await applyInboundKeyword({
    suppression: w.suppression,
    sendReply: async (r) => replies.push(r),
    companyId: TENANT,
    channel: 'sms',
    address: CALLER,
    body: 'STOP',
    externalId: 'sms-1',
    now: NOW,
  });
  assert.equal(out, 'recorded');
  assert.equal(replies.length, 1);
  for (const ch of PHONE_KEYED_CHANNELS) assert.equal(await sendAllowed(w.gate, ch), false, `${ch} blocked`);
});

test('a failed suppression write is reported, so the delivery is retried', () => {
  const broken = { suppress: () => ({ ok: false, error: 'storage_unavailable' }) };
  assert.deepEqual(recordPhoneOptOut(broken, TENANT, CALLER), { ok: false, reason: 'write_failed' });
  const throwing = { suppress: () => { throw new Error('down'); } };
  assert.deepEqual(recordPhoneOptOut(throwing, TENANT, CALLER), { ok: false, reason: 'write_failed' });
  assert.deepEqual(recordPhoneOptOut(broken, TENANT, ' '), { ok: false, reason: 'invalid_input' });
});

test('an opt-out with no rules wired is refused, never silently dropped', async () => {
  const w = world();
  const { rules, ...plain } = w.deps;
  assert.deepEqual(await decideCallFlow(input({ event: 'opt_out_requested' }), plain), { ok: false, reason: 'rules_unavailable' });
});

for (const [event, reason] of [['human_requested', 'person_requested'], ['urgent_reported', 'urgent'], ['complaint_reported', 'complaint']]) {
  test(`${event} opens a handoff record and stops automation on that thread`, async () => {
    const w = world();
    const out = await decideCallFlow(input({ event, humanAvailable: true }), w.deps);
    assert.deepEqual(out.actions.map((a) => a.type), ['open_handoff', 'offer_transfer']);
    assert.equal(out.actions[0].reason, reason);
    assert.deepEqual(await automatedReplyAllowed(w.handoffs, TENANT, 'call-1'), { allowed: false, reason: 'handed_off' });
    assert.deepEqual(await automatedReplyAllowed(w.handoffs, TENANT, 'call-other'), { allowed: true });
    assert.deepEqual(await automatedReplyAllowed(w.handoffs, OTHER, 'call-1'), { allowed: true }, 'other company unaffected');

    const missed = await decideCallFlow(input({ event: 'voicemail_left' }), w.deps);
    assert.deepEqual(missed.actions.map((a) => a.type), ['record_voicemail'], 'no automated callback after handoff');
    const booking = await decideCallFlow(
      input({ event: 'booking_requested', customerConfirmed: true, booking: { serviceId: 's1', slotStartIso: '2026-11-03T00:00:00Z' } }),
      w.deps,
    );
    assert.deepEqual(booking, { ok: false, reason: 'handed_off' });
    assert.equal(w.bookings.length, 0);
  });
}

test('a second escalation reuses the open handoff, and closing it lets automation resume', async () => {
  const w = world();
  const a = await decideCallFlow(input({ event: 'human_requested' }), w.deps);
  const b = await decideCallFlow(input({ event: 'urgent_reported' }), w.deps);
  assert.equal(a.actions[0].handoffId, b.actions[0].handoffId);
  assert.equal(w.handoffs.all().length, 1);
  assert.deepEqual(a.actions.at(-1).type, 'record_voicemail', 'nobody free means voicemail');
  assert.equal(await w.handoffs.close(TENANT, 'call-1', NOW), true);
  assert.deepEqual(await automatedReplyAllowed(w.handoffs, TENANT, 'call-1'), { allowed: true });
});

test('an escalation without a thread is refused when the rules are wired', async () => {
  const w = world();
  assert.deepEqual(await decideCallFlow(input({ event: 'human_requested', threadId: undefined }), w.deps), { ok: false, reason: 'thread_required' });
});

test('the handoff check fails closed when the store cannot be read', async () => {
  const store = { findOpen: async () => { throw new Error('db down'); } };
  assert.deepEqual(await automatedReplyAllowed(store, TENANT, 'call-1'), { allowed: false, reason: 'check_failed' });
  const w = world();
  w.deps.rules.handoffs = { ...w.handoffs, findOpen: store.findOpen };
  const missed = await decideCallFlow(input({ event: 'call_missed' }), w.deps);
  assert.ok(!missed.actions.some((a) => a.type === 'queue_callback'));
});

test('no booking without the caller confirming it on the call', async () => {
  const w = world();
  const booking = { serviceId: 's1', slotStartIso: '2026-11-03T00:00:00Z' };
  assert.deepEqual(await decideCallFlow(input({ event: 'booking_requested', booking }), w.deps), { ok: false, reason: 'booking_not_confirmed' });
  assert.deepEqual(
    await decideCallFlow(input({ event: 'booking_requested', booking, customerConfirmed: 'yes' }), w.deps),
    { ok: false, reason: 'booking_not_confirmed' },
  );
  assert.equal(w.bookings.length, 0);
  const ok = await decideCallFlow(input({ event: 'booking_requested', booking, customerConfirmed: true }), w.deps);
  assert.equal(ok.ok, true);
  assert.equal(w.bookings.length, 1);
});

test('escalation wording is classified conservatively', () => {
  assert.equal(classifyEscalation('Can I speak to a real person please'), 'person_requested');
  assert.equal(classifyEscalation('human please'), 'person_requested');
  assert.equal(classifyEscalation('There is water everywhere, a burst pipe'), 'urgent');
  assert.equal(classifyEscalation('I want to make a complaint about the clean'), 'complaint');
  assert.equal(classifyEscalation('Can you come Tuesday?'), null);
  assert.equal(classifyEscalation(''), null);
  assert.equal(classifyEscalation(42), null);
});
