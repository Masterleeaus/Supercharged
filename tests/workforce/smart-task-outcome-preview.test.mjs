import test from 'node:test';
import assert from 'node:assert/strict';
import { previewOutcomeSettings } from '../../server/workforce/smart-tasks/outcome-preview.ts';
import { getTemplate } from '../../server/workforce/smart-tasks/templates.ts';

const template = () => structuredClone(getTemplate('booking-confirmation-reminder'));
test('unconnected dependencies never appear available by default', () => {
  const result = previewOutcomeSettings(template());
  assert.equal(result.dependenciesAvailable, false);
  assert.equal(result.triggerAvailable, false);
  assert.equal(result.steps[0].available, false);
  assert.equal(result.steps[0].approvalRequired, true);
  assert.equal(result.escalation.available, false);
  assert.equal(result.requiresConfirmation, true);
});
test('bound approval action still requires an actual approval port', () => {
  const options = { boundActions: ['reminders.schedule', 'staff_tasks.create'], triggerReady: true };
  const missing = previewOutcomeSettings(template(), options);
  assert.equal(missing.steps[0].reason, 'The approval process is not connected.');
  assert.equal(missing.dependenciesAvailable, false);
  const ready = previewOutcomeSettings(template(), { ...options, approvalReady: true });
  assert.equal(ready.dependenciesAvailable, true);
  assert.equal(ready.requiresConfirmation, true);
  assert.equal(ready.steps[0].approvalRequired, true);
});
test('invalid definitions and injected execution authority are rejected', () => {
  assert.throws(() => previewOutcomeSettings({ ...template(), companyId: 'foreign' }));
  const task = template();
  task.steps[0].action = 'arbitrary.execute';
  assert.throws(() => previewOutcomeSettings(task));
});
test('conditional model step remains unavailable without explicit readiness and does not expose prompts', () => {
  const task = structuredClone(getTemplate('new-enquiry-routing'));
  const options = { boundActions: ['enquiries.find_duplicate', 'staff_tasks.create'], triggerReady: true };
  const original = structuredClone(task);
  const result = previewOutcomeSettings(task, options);
  const ai = result.steps.find(step => step.id === 'classify');
  assert.equal(ai.available, false);
  assert.equal(ai.conditional, true);
  assert.equal(JSON.stringify(result).includes(task.steps[2].instruction), false);
  assert.equal(previewOutcomeSettings(task, { ...options, modelReady: true }).dependenciesAvailable, true);
  assert.deepEqual(task, original);
});
