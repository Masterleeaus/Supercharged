// Issue 710: the model draft settings server start hands to the runtime. Paid plan only (owner, 16 December 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildModelDraft, describeModelDraftProblem } from '../../server/workforce/runtime/model-draft-config.ts';

const CO = '11111111-1111-4111-8111-111111111111';
const ENV = {
  WORKFORCE_MODEL_ENABLED: 'true',
  WORKFORCE_OPENAI_MODEL: 'gpt-test',
  WORKFORCE_OPENAI_API_KEY: 'sk_test_value_never_logged',
  WORKFORCE_MODEL_INPUT_MICROS_PER_MILLION: '150000',
  WORKFORCE_MODEL_OUTPUT_MICROS_PER_MILLION: '600000',
  WORKFORCE_MODEL_MAX_RUN_TOKENS: '4000',
  WORKFORCE_MODEL_MAX_RUN_MICROS: '50000',
  WORKFORCE_MODEL_ASSISTANT_MONTH_TOKENS: '5000000',
  WORKFORCE_MODEL_ASSISTANT_MONTH_MICROS: '8000000',
  WORKFORCE_MODEL_TEAMS_MONTH_TOKENS: '15000000',
  WORKFORCE_MODEL_TEAMS_MONTH_MICROS: '25000000',
};
const pool = {};
const redact = (_co, text) => text;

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

test('complete settings build a draft whose authorize step is the paid-plan check, asked every time', async () => {
  const entitlement = entitlementOf(true);
  const built = buildModelDraft(ENV, { pool, entitlement, redact });
  assert.equal(built.ok, true);
  assert.equal(built.draft.env, ENV);
  assert.equal(built.draft.pool, pool);
  assert.equal(built.draft.policy.model, 'gpt-test');
  assert.equal(built.draft.policy.caps.assistant.maxMicros, 8_000_000);
  assert.equal(built.draft.policy.caps.team.maxMicros, 25_000_000);
  assert.equal(built.draft.policy.caps.team.period, 'month');
  assert.equal(await built.draft.authorize(CO, 'run', 'run'), true);
  assert.equal(await built.draft.authorize(CO, 'run', 'run'), true);
  assert.equal(await built.draft.authorizeBeforeRun(CO), true);
  assert.deepEqual(entitlement.asked, [CO, CO, CO]);
});

test('a business without a paid plan, or a failing check, is refused', async () => {
  for (const answer of [false, undefined, 'yes', new Error('down')]) {
    const built = buildModelDraft(ENV, { pool, entitlement: entitlementOf(answer), redact });
    assert.equal(await built.draft.authorizeBeforeRun(CO), false);
    assert.equal(await built.draft.authorize(CO, 'run', 'run'), false);
  }
});

test('the model stays off when it is switched off, a setting is missing or there is no key', () => {
  assert.deepEqual(buildModelDraft({ ...ENV, WORKFORCE_MODEL_ENABLED: 'false' }, { pool, entitlement: entitlementOf(true), redact }), { ok: false, problem: 'model_disabled' });
  const missing = { ...ENV };
  delete missing.WORKFORCE_MODEL_MAX_RUN_TOKENS;
  assert.equal(buildModelDraft(missing, { pool, entitlement: entitlementOf(true), redact }).ok, false);
  for (const key of [undefined, '', '   ']) {
    const built = buildModelDraft({ ...ENV, WORKFORCE_OPENAI_API_KEY: key }, { pool, entitlement: entitlementOf(true), redact });
    assert.deepEqual(built, { ok: false, problem: 'key_missing' });
  }
});

test('problem lines name the setting and never echo a value', () => {
  const line = describeModelDraftProblem('key_missing');
  assert.match(line, /WORKFORCE_OPENAI_API_KEY/);
  assert.ok(!line.includes('sk_test'));
  assert.match(describeModelDraftProblem('model_disabled'), /switched off/);
});

test('an unknown reasoning effort keeps the model off with a safe log line; a valid one builds', () => {
  const entitlement = entitlementOf(true);
  const bad = buildModelDraft({ ...ENV, WORKFORCE_MODEL_REASONING_EFFORT: 'turbo' }, { pool, entitlement, redact });
  assert.deepEqual(bad, { ok: false, problem: 'reasoning_effort_invalid' });
  const line = describeModelDraftProblem('reasoning_effort_invalid');
  assert.match(line, /WORKFORCE_MODEL_REASONING_EFFORT/);
  assert.equal(line.includes('turbo'), false);
  assert.equal(buildModelDraft({ ...ENV, WORKFORCE_MODEL_REASONING_EFFORT: 'low' }, { pool, entitlement, redact }).ok, true);
  assert.equal(entitlement.asked.length, 0);
});

test('commercial draft requires explicit trusted config and domain policy, not legacy pools or a global key', async () => {
  const env = {...Object.fromEntries(Object.entries(ENV).filter(([key]) => !key.includes('_MONTH_') && key !== 'WORKFORCE_OPENAI_API_KEY')), WORKFORCE_MODEL_COMMERCIAL_REQUIRED:'true'};
  const entitlement = entitlementOf(true);
  const deps = {pool, entitlement, redact};
  assert.deepEqual(buildModelDraft({...ENV,WORKFORCE_MODEL_COMMERCIAL_REQUIRED:'true'},deps),{ok:false,problem:'commercial_config_missing'});
  const commercial = {priceCurrency:'AUD',priceRevision:'approved-test-v1',managedCeilings:{},
    managedCredential:async()=>{throw Error('no credential read during configuration');},byokCredential:async()=>{throw Error('no credential read during configuration');}};
  assert.deepEqual(buildModelDraft(env,{...deps,commercial}),{ok:false,problem:'domain_policy_missing'});
  const resolveTokenPolicy = async()=>null;
  for (const config of [{...commercial,priceCurrency:'USD'},{...commercial,priceRevision:''},{...commercial,byokCredential:undefined}]) {
    assert.deepEqual(buildModelDraft(env,{...deps,commercial:config,resolveTokenPolicy}),{ok:false,problem:'commercial_config_missing'});
  }
  for (const input of [env,{...env,WORKFORCE_OPENAI_API_KEY:'legacy-fixture-key'}]) {
    const built=buildModelDraft(input,{...deps,commercial,resolveTokenPolicy});
    assert.equal(built.ok,true);
    assert.deepEqual(built.draft.policy.caps,{});
    assert.equal(built.draft.commercial,commercial);
    assert.equal(built.draft.resolveTokenPolicy,resolveTokenPolicy);
    assert.equal(built.draft.env.WORKFORCE_OPENAI_API_KEY,undefined);
    assert.equal(built.draft.env.WORKFORCE_MODEL_COMMERCIAL_REQUIRED,'true');
    assert.equal(await built.draft.authorize(CO,'run','call'),true);
  }
  assert.equal(entitlement.asked.length,2);
  assert.equal(buildModelDraft({...env,WORKFORCE_MODEL_ENABLED:'false'},{...deps,commercial,resolveTokenPolicy}).ok,false);
});
