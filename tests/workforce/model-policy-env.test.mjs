// Approved model price and caps from server configuration (issue 710).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readModelPolicy, describeModelPolicyProblem, MODEL_POLICY_ENV_KEYS } from '../../server/workforce/runtime/model-policy-env.ts';
import { createModelBudgetPort } from '../../server/workforce/runtime/model-budget.mjs';

const GOOD = Object.freeze({
  WORKFORCE_MODEL_ENABLED: 'true',
  WORKFORCE_OPENAI_MODEL: 'gpt-test-1',
  WORKFORCE_OPENAI_API_KEY: 'sk-not-read-here',
  WORKFORCE_MODEL_INPUT_MICROS_PER_MILLION: '150000',
  WORKFORCE_MODEL_OUTPUT_MICROS_PER_MILLION: '600000',
  WORKFORCE_MODEL_MAX_RUN_TOKENS: '20000',
  WORKFORCE_MODEL_MAX_RUN_MICROS: '50000',
  WORKFORCE_MODEL_MAX_COMPANY_DAY_TOKENS: '500000',
  WORKFORCE_MODEL_MAX_COMPANY_DAY_MICROS: '2000000',
});

test('a complete configuration gives the exact approved policy', () => {
  const result = readModelPolicy(GOOD);
  assert.equal(result.ok, true);
  assert.deepEqual(result.policy, {
    model: 'gpt-test-1',
    inputMicrosPerMillion: 150000,
    outputMicrosPerMillion: 600000,
    maxRunTokens: 20000,
    maxRunMicros: 50000,
    maxCompanyDayTokens: 500000,
    maxCompanyDayMicros: 2000000,
  });
  assert.ok(Object.isFrozen(result.policy));
  assert.equal(Object.hasOwn(result.policy, 'apiKey'), false, 'the key is never copied into the policy');
});

test('the policy is accepted by the existing priced budget', () => {
  const { policy } = readModelPolicy(GOOD);
  assert.doesNotThrow(() => createModelBudgetPort('11111111-1111-4111-8111-111111111111', async () => undefined, policy));
});

test('the model stays off unless explicitly enabled and named', () => {
  assert.deepEqual(readModelPolicy({ ...GOOD, WORKFORCE_MODEL_ENABLED: 'TRUE' }), { ok: false, problem: 'model_disabled' });
  assert.deepEqual(readModelPolicy({ ...GOOD, WORKFORCE_MODEL_ENABLED: undefined }), { ok: false, problem: 'model_disabled' });
  assert.deepEqual(readModelPolicy({ ...GOOD, WORKFORCE_OPENAI_MODEL: ' ' }), { ok: false, problem: 'model_missing' });
  assert.deepEqual(readModelPolicy({ ...GOOD, WORKFORCE_OPENAI_MODEL: 'bad model/x' }), { ok: false, problem: 'model_missing' });
  assert.deepEqual(readModelPolicy(null), { ok: false, problem: 'model_disabled' });
});

test('every price and cap is required, with no default', () => {
  for (const key of MODEL_POLICY_ENV_KEYS) {
    for (const missing of [undefined, '', '   ']) {
      const result = readModelPolicy({ ...GOOD, [key]: missing });
      assert.deepEqual(result, { ok: false, problem: { setting: key, problem: 'missing' } }, key);
    }
  }
});

test('only plain positive whole numbers are accepted', () => {
  const key = 'WORKFORCE_MODEL_MAX_RUN_MICROS';
  for (const bad of ['0', '-5', '1.5', '1e6', '0x10', '012', '1 000', '1,000', 'NaN', 'Infinity', '+7']) {
    assert.deepEqual(readModelPolicy({ ...GOOD, [key]: bad }), { ok: false, problem: { setting: key, problem: 'not_a_whole_number' } }, bad);
  }
  assert.deepEqual(readModelPolicy({ ...GOOD, [key]: '99999999999999999' }).ok, false);
  assert.deepEqual(readModelPolicy({ ...GOOD, WORKFORCE_MODEL_MAX_COMPANY_DAY_MICROS: '10000000000001' }),
    { ok: false, problem: { setting: 'WORKFORCE_MODEL_MAX_COMPANY_DAY_MICROS', problem: 'out_of_range' } });
  assert.equal(readModelPolicy({ ...GOOD, [key]: ' 50000 ' }).ok, true, 'surrounding spaces are trimmed');
});

test('a run cap above the daily cap is refused', () => {
  assert.deepEqual(readModelPolicy({ ...GOOD, WORKFORCE_MODEL_MAX_RUN_TOKENS: '600000' }),
    { ok: false, problem: { setting: 'caps', problem: 'run_cap_above_day_cap' } });
  assert.deepEqual(readModelPolicy({ ...GOOD, WORKFORCE_MODEL_MAX_RUN_MICROS: '3000000' }),
    { ok: false, problem: { setting: 'caps', problem: 'run_cap_above_day_cap' } });
});

test('problem descriptions name the setting and never echo a value', () => {
  const secretish = 'sk-live-should-not-appear';
  const result = readModelPolicy({ ...GOOD, WORKFORCE_MODEL_MAX_RUN_TOKENS: secretish });
  const line = describeModelPolicyProblem(result.problem);
  assert.match(line, /WORKFORCE_MODEL_MAX_RUN_TOKENS/);
  assert.equal(line.includes(secretish), false);
  assert.match(describeModelPolicyProblem('model_disabled'), /switched off/);
  assert.match(describeModelPolicyProblem({ setting: 'caps', problem: 'run_cap_above_day_cap' }), /daily cap/);
});
