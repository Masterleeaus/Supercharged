import test from 'node:test';
import assert from 'node:assert/strict';
import { sameApprovalInput } from '../../server/workforce/smart-tasks/approval-binding.ts';
import { runSmartTask, resumeSmartTask, createMemoryRunClaims } from '../../server/workforce/smart-tasks/runner.ts';
import { instantiateTemplate } from '../../server/workforce/smart-tasks/templates.ts';

test('approval input comparison is exact and never invokes a getter', () => {
  assert.equal(sameApprovalInput({ ref: 'a', count: 1 }, { count: 1, ref: 'a' }), true);
  assert.equal(sameApprovalInput({ ref: 'a' }, { ref: 'b' }), false);
  assert.equal(sameApprovalInput({ count: '1' }, { count: 1 }), false);
  assert.equal(sameApprovalInput({ ref: 'a', extra: true }, { ref: 'a' }), false);
  assert.equal(sameApprovalInput({ count: Infinity }, { count: Infinity }), false);
  assert.equal(sameApprovalInput(Object.create({ ref: 'a' }), { ref: 'a' }), false);
  let called = false;
  const input = { get ref() { called = true; return 'a'; } };
  assert.equal(sameApprovalInput(input, { ref: 'a' }), false);
  assert.equal(called, false);
});

async function setup() {
  const calls = [];
  const deps = { actions: { async perform(req) { calls.push(req); return { ok: true }; } }, claims: createMemoryRunClaims(), now: () => 100 };
  const task = { ...instantiateTemplate('booking-confirmation-reminder', { companyId: 'c1', ownerUserId: 'u1' }), state: 'active' };
  const facts = { booking: { status: 'confirmed', ref: 'b1' } };
  const first = await runSmartTask(task, { kind: 'event', ref: 'b1', facts }, deps);
  assert.equal(first.receipt.outcome, 'awaiting_approval');
  return { calls, deps, task, facts, paused: first.paused };
}

test('changed facts cannot redirect an approved reminder', async () => {
  const { calls, deps, task, facts, paused } = await setup();
  facts.booking.ref = 'b2';
  const result = await resumeSmartTask(task, paused, { approved: true }, deps);
  assert.equal(result.receipt.reason, 'approval_input_changed');
  assert.equal(result.receipt.outcome, 'cancelled');
  assert.equal(calls.length, 0);
});

test('changed action, cursor or non-boolean approval cannot dispatch', async () => {
  for (const variant of ['action', 'cursor', 'decision', 'condition']) {
    const { calls, deps, task, facts, paused } = await setup();
    if (variant === 'action') task.steps[0].action = 'invoices.prepare';
    if (variant === 'cursor') paused.nextStep = 1;
    if (variant === 'condition') facts.booking.status = 'cancelled';
    const result = await resumeSmartTask(task, paused, { approved: variant === 'decision' ? 'true' : true }, deps);
    assert.equal(result.receipt.outcome, 'cancelled', variant);
    assert.equal(calls.length, 0, variant);
  }
});

test('matching approval still dispatches only the exact displayed input', async () => {
  const { calls, deps, task, paused } = await setup();
  const result = await resumeSmartTask(task, paused, { approved: true }, deps);
  assert.equal(result.receipt.outcome, 'completed');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].approved, true);
  assert.deepEqual(calls[0].input, paused.receipt.pending.input);
});
