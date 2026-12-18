import test from 'node:test';
import assert from 'node:assert/strict';
import { OVERDUE_REVIEW_SPEC, QUOTE_REVIEW_SPEC } from '../../server/workforce/smart-tasks/review-task-spec.ts';
import { createOverdueRollout } from '../../server/workforce/smart-tasks/overdue-rollout.ts';
import { overdueDefinition, overdueMinimum, reviewDefinition, reviewMinimum } from '../../server/workforce/smart-tasks/overdue-configuration.ts';
import { OVERDUE_SWEEP_JOB_ID, scheduleTenantOverdueSweep } from '../../server/workforce/smart-tasks/overdue-sweep.ts';
import { getTemplate } from '../../server/workforce/smart-tasks/templates.ts';
import { validateSmartTask } from '../../server/workforce/smart-tasks/validate.ts';

const A = '11111111-1111-4111-8111-111111111111';
const request = { companyId: A, ownerUserId: 'owner' };

test('review specs match their canonical templates and keep overdue names stable', () => {
  assert.equal(OVERDUE_REVIEW_SPEC.sweepJobId, OVERDUE_SWEEP_JOB_ID);
  assert.equal(OVERDUE_SWEEP_JOB_ID, 'smart-task-overdue-sweep');
  assert.notEqual(QUOTE_REVIEW_SPEC.sweepJobId, OVERDUE_REVIEW_SPEC.sweepJobId);
  for (const spec of [OVERDUE_REVIEW_SPEC, QUOTE_REVIEW_SPEC]) {
    assert.ok(Object.isFrozen(spec));
    const template = getTemplate(spec.taskId);
    assert.equal(template.trigger.type, 'schedule');
    assert.equal(template.trigger.at, spec.at);
    assert.deepEqual(template.steps.map((s) => s.id), [spec.readStepId, 'stop-none', 'task']);
    assert.equal(template.steps[0].action, spec.readAction);
    assert.equal(template.steps[2].action, 'staff_tasks.create');
    assert.ok(template.steps.every((s) => s.kind !== 'ai'));
  }
  assert.deepEqual(QUOTE_REVIEW_SPEC.portMinimum(4), { minimumQuoteCount: 4 });
  assert.deepEqual(OVERDUE_REVIEW_SPEC.portMinimum(4), { minimumOverdueCount: 4 });
});

test('quote definitions change only the stop minimum, and never cross with overdue', () => {
  const base = reviewDefinition(QUOTE_REVIEW_SPEC, '1.0.0', 1);
  assert.deepEqual(base, getTemplate('quote-follow-up'));
  assert.equal(reviewMinimum(QUOTE_REVIEW_SPEC, base), 1);
  const five = reviewDefinition(QUOTE_REVIEW_SPEC, '1.0.3', 5);
  assert.ok(validateSmartTask(five).ok);
  assert.deepEqual(five.steps[1].when, [{ field: 'steps.outstanding.count', op: 'lte', value: 4 }]);
  assert.equal(reviewMinimum(QUOTE_REVIEW_SPEC, five), 5);
  // A quote definition is not a supported overdue definition, and the reverse.
  assert.equal(overdueMinimum(five), null);
  assert.equal(reviewMinimum(QUOTE_REVIEW_SPEC, overdueDefinition('1.0.2', 5)), null);
  assert.throws(() => reviewDefinition(QUOTE_REVIEW_SPEC, '1.0.0', 2), /Invalid review configuration/);
  assert.throws(() => reviewDefinition(QUOTE_REVIEW_SPEC, '1.0.1', 0), /Invalid review configuration/);
  // A tampered step (customer send) is rejected as unsupported.
  const tampered = structuredClone(five);
  tampered.steps[2] = { id: 'task', kind: 'action', action: 'messages.send', input: {} };
  assert.equal(reviewMinimum(QUOTE_REVIEW_SPEC, tampered), null);
});

test('quote rollout has its own default-off switch and allows only the quote read and the internal task', async () => {
  const env = { SMART_TASK_OVERDUE_ENABLED: 'true', SMART_TASK_OVERDUE_COMPANY_IDS: A };
  const quote = createOverdueRollout(env, QUOTE_REVIEW_SPEC), overdue = createOverdueRollout(env);
  // The overdue switch never turns quote follow-up on.
  assert.equal(quote.enabled(), false);
  assert.equal(await quote.authorize(request), false);
  assert.equal(await overdue.authorize(request), true);
  env.SMART_TASK_QUOTE_ENABLED = 'true'; env.SMART_TASK_QUOTE_COMPANY_IDS = A;
  assert.equal(quote.enabled(), true);
  for (const action of [undefined, 'quotes.outstanding_summary', 'staff_tasks.create']) assert.equal(await quote.authorize({ ...request, action }), true);
  for (const action of ['invoices.overdue_summary', 'messages.send', 'messages.draft', '']) assert.equal(await quote.authorize({ ...request, action }), false);
  assert.equal(await overdue.authorize({ ...request, action: 'quotes.outstanding_summary' }), false);
  env.SMART_TASK_QUOTE_COMPANY_IDS = '*';
  assert.equal(quote.enabled(), false);
});

test('quote sweep is a separate job on the shared scheduler and ticks the quote task', async () => {
  const specs = [];
  const page = [];
  scheduleTenantOverdueSweep({
    schedule: (spec) => specs.push(spec),
    companyDb: { async query(sql, values) { page.push(values); return { rows: [], rowCount: 0 }; } },
    deps: { pool: { async connect() { assert.fail('empty page opens no tenant connection'); } }, now: () => 1_700_000_000_000, authorize: async () => true },
    enabled: () => true,
    report: () => {},
    spec: QUOTE_REVIEW_SPEC,
  });
  assert.equal(specs.length, 1);
  assert.equal(specs[0].id, 'smart-task-quote-sweep');
  assert.equal(specs[0].kind, 'recurring');
  await specs[0].work();
  assert.deepEqual(page, [[null, 64]]);
});
