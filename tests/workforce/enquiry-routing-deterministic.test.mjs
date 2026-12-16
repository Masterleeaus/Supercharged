// Exercise the existing Smart Task runner and built-in template, not a donor reconstruction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { instantiateTemplate } from '../../server/workforce/smart-tasks/templates.ts';
import { createMemoryRunClaims, runSmartTask } from '../../server/workforce/smart-tasks/runner.ts';

const companyId = '11111111-1111-4111-8111-111111111111';
const ownerUserId = '22222222-2222-4222-8222-222222222222';
function world(preview, options = {}) {
  const task = { ...instantiateTemplate('new-enquiry-routing', { companyId, ownerUserId }), state: 'active' };
  const calls = { actions: [], ai: 0, reserve: 0, settle: 0, journal: [] };
  const trigger = { kind: 'event', ref: 'message-1', facts: { companyId, message: {
    ref: 'message-1', contactRef: 'contact-1', subject: 'New enquiry', preview, ...options.message,
  } } };
  const deps = {
    actions: { async perform(request) {
      calls.actions.push(request);
      return { ok: true, output: request.action === 'enquiries.find_duplicate' ? { found: options.duplicate === true } : {} };
    } },
    ai: { async complete() { calls.ai++; return { ok: true, output: { category: 'other' }, tokensUsed: 7 }; } },
    budget: { reserve() { calls.reserve++; return true; }, settle() { calls.settle++; } },
    claims: createMemoryRunClaims(), now: () => 100,
  };
  if (options.durable) deps.journal = { runKey: 'durable-run-1', beginStep: async index => { calls.journal.push(['begin', index]); }, completeStep: async index => { calls.journal.push(['complete', index]); } };
  return { task, trigger, deps, calls };
}

for (const [preview, category] of [['Please book.', 'booking'], ['Please send a quote', 'quote'], ['Please call me back', 'callback'], ['I have a complaint.', 'complaint']]) {
  test('exact ' + category + ' reaches canonical staff task without model or budget', async () => {
    const w = world(preview);
    const result = await runSmartTask(w.task, w.trigger, w.deps);
    assert.equal(result.receipt.outcome, 'completed');
    assert.equal(result.receipt.aiCalls, 0);
    assert.equal(result.receipt.tokensUsed, 0);
    assert.equal(w.calls.ai + w.calls.reserve + w.calls.settle, 0);
    assert.deepEqual(w.calls.actions.map(x => x.action), ['enquiries.find_duplicate', 'staff_tasks.create']);
    assert.equal(w.calls.actions[1].input.category, category);
    assert.equal(w.calls.actions[1].input.messageRef, 'message-1');
    assert.equal(w.calls.actions[1].companyId, companyId);
    assert.equal(w.calls.actions[1].approved, false);
    assert.equal((await runSmartTask(w.task, w.trigger, w.deps)).receipt.outcome, 'duplicate');
    assert.equal(w.calls.actions.length, 2);
  });
}
test('mixed or negative text and contradictory subject do not enter deterministic classification', async () => {
  for (const [preview, message] of [['Please book and send a quote', {}], ['Please do not book', {}], ['Please book', { subject: 'Please send a quote' }]]) {
    const w = world(preview, { message });
    const result = await runSmartTask(w.task, w.trigger, w.deps);
    assert.equal(result.receipt.aiCalls, 1);
    assert.equal(w.calls.reserve, 1);
    assert.equal(w.calls.actions[1].input.category, 'other');
  }
});
test('existing category, duplicate and foreign tenant guards take precedence', async () => {
  const categorized = world('Please book', { message: { category: 'billing' } });
  await runSmartTask(categorized.task, categorized.trigger, categorized.deps);
  assert.equal(categorized.calls.ai, 0);
  assert.equal(categorized.calls.actions[1].input.givenCategory, 'billing');
  assert.equal(Object.hasOwn(categorized.calls.actions[1].input, 'category'), false);
  const duplicate = world('Please book', { duplicate: true });
  await runSmartTask(duplicate.task, duplicate.trigger, duplicate.deps);
  assert.equal(duplicate.calls.actions.length, 1);
  assert.equal(duplicate.calls.ai, 0);
  const foreign = world('Please book');
  foreign.trigger.facts.companyId = ownerUserId;
  assert.equal((await runSmartTask(foreign.task, foreign.trigger, foreign.deps)).receipt.reason, 'company_mismatch');
  assert.equal(foreign.calls.actions.length, 0);
});
test('exact route completes existing durable checkpoint without model configuration', async () => {
  const w = world('Please book', { durable: true });
  delete w.deps.ai;
  delete w.deps.budget;
  assert.equal((await runSmartTask(w.task, w.trigger, w.deps)).receipt.outcome, 'completed');
  assert.deepEqual(w.calls.journal, [0, 1, 2, 3].flatMap(i => [['begin', i], ['complete', i]]));
  assert.equal(w.calls.actions[1].input.category, 'booking');
});
test('unrelated custom classification steps retain existing model path', async () => {
  const w = world('Please book');
  delete w.task.templateId;
  assert.equal((await runSmartTask(w.task, w.trigger, w.deps)).receipt.aiCalls, 1);
});
