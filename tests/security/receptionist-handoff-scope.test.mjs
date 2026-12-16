import test from 'node:test';
import assert from 'node:assert/strict';
import { decideCallFlow } from '../../server/modules/comms/telephony-call-flow.ts';
import { createInMemoryHandoffStore } from '../../server/modules/comms/receptionist-rules.ts';

const tenant = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const now = new Date('2026-11-02T03:00:00Z');
const input = (overrides = {}) => ({
  routeTenantId: tenant, eventTenantId: tenant, event: 'call_missed',
  callerPhone: '+61400111222', humanAvailable: false, actorId: 'system',
  threadId: 'call-1', ...overrides,
});
const booking = { event: 'booking_requested', customerConfirmed: true, booking: { serviceId: 'svc-1', slotStartIso: '2026-11-03T00:00:00Z' } };
function world() {
  const calls = { gate: 0, booking: 0, lookup: 0 };
  const handoffs = createInMemoryHandoffStore();
  const deps = {
    gate: { check: async () => { calls.gate++; return { allowed: true }; }, recordBlock: async () => {} },
    handoffToScheduled: async () => { calls.booking++; return { receiptId: 'r1' }; },
    rules: { suppression: {}, now: () => now, handoffs: { ...handoffs, findOpen: async (company, thread) => { calls.lookup++; return handoffs.findOpen(company, thread); } } },
  };
  return { calls, handoffs, deps };
}

for (const threadId of [undefined, '', ' ', ' call-1 ', 12]) {
  test(`configured rules fail closed for invalid thread ${JSON.stringify(threadId)}`, async () => {
    const w = world();
    for (const event of ['call_missed', 'voicemail_left']) {
      const result = await decideCallFlow(input({ event, threadId }), w.deps);
      assert.deepEqual(result.actions.map(action => action.type), ['record_voicemail']);
    }
    assert.deepEqual(await decideCallFlow(input({ ...booking, threadId }), w.deps), { ok: false, reason: 'handed_off' });
    assert.deepEqual(await decideCallFlow(input({ event: 'complaint_reported', threadId }), w.deps), { ok: false, reason: 'thread_required' });
    assert.deepEqual(w.calls, { gate: 0, booking: 0, lookup: 0 });
    assert.equal(w.handoffs.all().length, 0);
  });
}

test('open handoff suppresses effects; closing it allows normal scoped behavior', async () => {
  const w = world();
  await w.handoffs.open(tenant, 'call-1', 'urgent', now);
  assert.deepEqual((await decideCallFlow(input(), w.deps)).actions.map(action => action.type), ['record_voicemail']);
  assert.deepEqual(await decideCallFlow(input(booking), w.deps), { ok: false, reason: 'handed_off' });
  assert.equal(w.calls.booking, 0);
  assert.equal(w.calls.gate, 0);
  await w.handoffs.close(tenant, 'call-1', now);
  assert.deepEqual((await decideCallFlow(input(), w.deps)).actions.map(action => action.type), ['record_voicemail', 'queue_callback']);
  assert.equal((await decideCallFlow(input(booking), w.deps)).ok, true);
  assert.equal(w.calls.booking, 1);
  assert.equal(w.calls.gate, 1);
});

test('different company handoff does not block the current company', async () => {
  const w = world();
  await w.handoffs.open(other, 'call-1', 'complaint', now);
  assert.deepEqual((await decideCallFlow(input(), w.deps)).actions.map(action => action.type), ['record_voicemail', 'queue_callback']);
  assert.equal(w.calls.gate, 1);
});

test('legacy caller without configured handoff rules keeps prior behavior', async () => {
  const w = world();
  const { rules, ...plain } = w.deps;
  assert.deepEqual((await decideCallFlow(input({ threadId: undefined }), plain)).actions.map(action => action.type), ['record_voicemail', 'queue_callback']);
  assert.equal((await decideCallFlow(input({ ...booking, threadId: undefined }), plain)).ok, true);
  assert.equal(w.calls.booking, 1);
});

test('unreadable handoff store still denies both effects', async () => {
  const w = world();
  w.deps.rules.handoffs.findOpen = async () => { throw new Error('unavailable'); };
  assert.deepEqual((await decideCallFlow(input(), w.deps)).actions.map(action => action.type), ['record_voicemail']);
  assert.deepEqual(await decideCallFlow(input(booking), w.deps), { ok: false, reason: 'handed_off' });
  assert.equal(w.calls.gate, 0);
  assert.equal(w.calls.booking, 0);
});
