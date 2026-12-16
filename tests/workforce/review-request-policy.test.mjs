import test from 'node:test';
import assert from 'node:assert/strict';
import { role as field } from '../../server/workforce/catalogue/roles/field-review-request.ts';
import { role as trades } from '../../server/workforce/catalogue/roles/trades-review-request.ts';

for (const [role, tool] of [[field, 'reviews.request'], [trades, 'customer_messages.send']]) {
  test(`${role.id}: existing role requires neutral eligibility and independent complaint handling`, () => {
    const text = [role.description, role.systemPrompt, ...role.guardrails].join('\n');
    assert.match(role.systemPrompt, /same objective eligibility criteria regardless of positive, neutral or negative feedback/);
    assert.match(role.systemPrompt, /verified parent-job completion/);
    assert.match(role.systemPrompt, /uniformly applied safety or contact restriction/);
    assert.match(role.systemPrompt, /re-evaluate after clearance without requiring positive feedback/);
    assert.match(text, /customer care/);
    assert.doesNotMatch(text, /satisfactory .* job|no open complaint|has not raised a complaint|do not send them to a review site|do not send an unhappy customer/i);
  });
  test(`${role.id}: existing action remains critical and tenant scoped`, () => {
    assert.match(role.systemPrompt, /canonical consent, suppression, frequency, quiet-hours and approval checks/);
    assert.match(role.systemPrompt, /durable one-request-per-job claim/);
    assert.match(role.systemPrompt, /Never resend a confirmed request; reconcile uncertain delivery first/);
    assert.match(role.systemPrompt, /Missing evidence means no send/);
    assert.equal(role.companyScope, 'required');
    assert.equal(role.autonomy, 'auto');
    assert.equal(role.toolRisk[tool], 'critical');
    assert.equal(role.toolAccess[tool], 'write');
  });
}
