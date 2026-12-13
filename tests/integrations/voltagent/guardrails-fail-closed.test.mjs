/**
 * W10 (#391): fail-closed contract tests for the VoltAgent guardrail adapter on main.
 * Verdict rules stay in server/services/ai-runtime/guardrail.ts. These tests pin the adapter's shape rules.
 * The adapter uses the @voltagent/core 2.11.1 input guardrail shape (#384): it takes
 * { inputText, context: OperationContext } and returns { pass, action, message }.
 * No network, no database.
 * Run: node --test --experimental-strip-types tests/integrations/voltagent/guardrails-fail-closed.test.mjs
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { toVoltGuardrail, VOLTAGENT_COMPANY_KEY } from '../../../server/integrations/voltagent/guardrails/adapter.ts';

const ctx = (companyId) => ({ context: new Map(companyId === undefined ? [] : [[VOLTAGENT_COMPANY_KEY, companyId]]) });
const input = { inputText: 'hello', context: ctx('co-1') };
const DEFAULT_BLOCK = { pass: false, action: 'block', message: 'blocked by guardrail' };

test('W10 a guardrail that throws blocks; it never returns a pass', async () => {
  const guard = toVoltGuardrail({
    evaluate: () => {
      throw new Error('screen offline');
    },
  });
  const out = await guard(input);
  assert.equal(out.pass, false);
  assert.equal(out.action, 'block');
  assert.doesNotMatch(out.message ?? '', /screen offline/);
});

test('W10 a missing tenant blocks before the guardrail runs', async () => {
  let ran = false;
  const guard = toVoltGuardrail({ evaluate: () => { ran = true; return { pass: true }; } });
  const out = await guard({ inputText: 'hello', context: ctx(undefined) });
  assert.equal(out.pass, false);
  assert.equal(ran, false);
});

test('W10 null, undefined and string verdicts block with the default reason', async () => {
  for (const verdict of [null, undefined, 'pass', true]) {
    const guard = toVoltGuardrail({ evaluate: () => verdict });
    assert.deepEqual(await guard(input), DEFAULT_BLOCK, `verdict ${String(verdict)}`);
  }
});

test('W10 a string pass value blocks (only boolean true passes)', async () => {
  const guard = toVoltGuardrail({ evaluate: () => ({ pass: 'true' }) });
  assert.equal((await guard(input)).pass, false);
});

test('W10 a pass verdict drops any reason and returns exactly an allow', async () => {
  const guard = toVoltGuardrail({ evaluate: () => ({ pass: true, reason: 'ignored' }) });
  assert.deepEqual(await guard(input), { pass: true, action: 'allow' });
});

test('W10 a block verdict without a string reason gets the default reason', async () => {
  const guard = toVoltGuardrail({ evaluate: () => ({ pass: false, reason: 42 }) });
  assert.deepEqual(await guard(input), DEFAULT_BLOCK);
});

test('W10 a block verdict keeps its string reason', async () => {
  const guard = toVoltGuardrail({ evaluate: () => ({ pass: false, reason: 'blocked term' }) });
  assert.deepEqual(await guard(input), { pass: false, action: 'block', message: 'blocked term' });
});

test('W10 the stage passed to the screen is always input', async () => {
  const seen = [];
  const guard = toVoltGuardrail({
    evaluate: (req) => {
      seen.push(req.context.stage);
      return { pass: true };
    },
  });
  await guard(input);
  assert.deepEqual(seen, ['input']);
});

test('W10 a non-string text is screened as empty text, not as an object', async () => {
  const seen = [];
  const guard = toVoltGuardrail({
    evaluate: (req) => {
      seen.push(req.text);
      return { pass: true };
    },
  });
  await guard({ inputText: { nested: 'x' }, context: ctx('co-1') });
  assert.deepEqual(seen, ['']);
});
