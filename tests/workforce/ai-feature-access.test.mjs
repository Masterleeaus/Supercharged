// Issue 710: which AI features need a paid plan. Owner decisions 16 December 2026: the Assistant and the Agent
// Teams are paid plan only; free plans keep Smart Tasks and the low-token AI features the repo defines.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAiFeatureAccess, aiFeatureNeedsPaidPlan, PAID_AI_FEATURES, FREE_AI_FEATURES,
} from '../../server/workforce/runtime/ai-feature-access.ts';

const CO = '11111111-1111-4111-8111-111111111111';

function entitlementOf(answer) {
  const asked = [];
  return {
    asked,
    async hasPaidPlan(companyId) {
      asked.push(companyId);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}

test('the Assistant, the Agent Teams and their shared runtime need a paid plan', async () => {
  assert.deepEqual([...PAID_AI_FEATURES].sort(), ['agent_team', 'assistant', 'workforce_run']);
  for (const feature of PAID_AI_FEATURES) {
    assert.equal(aiFeatureNeedsPaidPlan(feature), true);
    const paid = entitlementOf(true);
    assert.equal(await createAiFeatureAccess({ entitlement: paid }).allowed(CO, feature), true);
    assert.deepEqual(paid.asked, [CO]);
    const free = entitlementOf(false);
    assert.equal(await createAiFeatureAccess({ entitlement: free }).allowed(CO, feature), false);
  }
});

test('free plans keep Smart Task AI steps and setup and Front Desk Free answers, without asking the plan', async () => {
  assert.deepEqual([...FREE_AI_FEATURES].sort(), ['front_desk_faq', 'smart_task_setup', 'smart_task_step']);
  for (const feature of FREE_AI_FEATURES) {
    assert.equal(aiFeatureNeedsPaidPlan(feature), false);
    const free = entitlementOf(false);
    assert.equal(await createAiFeatureAccess({ entitlement: free }).allowed(CO, feature), true);
    assert.deepEqual(free.asked, []);
  }
});

test('unknown features, bad business ids and errors are refused', async () => {
  const paid = entitlementOf(true);
  const access = createAiFeatureAccess({ entitlement: paid });
  assert.equal(aiFeatureNeedsPaidPlan('voice'), null);
  assert.equal(await access.allowed(CO, 'voice'), false);
  assert.equal(await access.allowed(CO, ''), false);
  assert.equal(await access.allowed('not-a-uuid', 'smart_task_step'), false);
  assert.equal(await access.allowed('not-a-uuid', 'assistant'), false);
  assert.equal(await access.allowed(undefined, 'assistant'), false);
  assert.deepEqual(paid.asked, []);
  const broken = createAiFeatureAccess({ entitlement: entitlementOf(new Error('db down')) });
  assert.equal(await broken.allowed(CO, 'agent_team'), false);
  assert.equal(await broken.allowed(CO, 'smart_task_step'), true);
});
