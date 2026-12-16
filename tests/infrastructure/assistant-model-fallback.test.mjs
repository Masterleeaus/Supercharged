/**
 * Tests for server/intelligence/assistant-model-fallback.ts: the bounded model draft behind the Assistant's
 * verified reads (issue 474). The runtime, catalogue and plan check are fakes, so no model is called.
 * Run: node --test --experimental-transform-types tests/infrastructure/assistant-model-fallback.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ASSISTANT_ROLE_ID, MAX_DRAFT_CHARS, createAssistantModelFallback } from '../../server/intelligence/assistant-model-fallback.ts';
import { role as assistantRole } from '../../server/workforce/catalogue/roles/workspace-assistant.ts';

const CO = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const RUN = '33333333-3333-4333-8333-333333333333';
const CONTEXT = { companyId: CO, actorId: 'user-1', purpose: 'assistant', nowMs: 0 };
const ROLE = { ...assistantRole, toolAccess: {}, handoffTo: [] };

function fakeRuntime({ scope = CO, model = { model: 'm', version: 'v1' }, start } = {}) {
  const calls = { create: [], start: [], cancel: [] };
  return {
    calls,
    companyScope: scope,
    model,
    engine: {
      async createRun(input) {
        calls.create.push(input);
        return { ok: true, run: { id: RUN } };
      },
      async startRun(companyId, runId, input) {
        calls.start.push({ companyId, runId, input });
        return start ? start() : { ok: true, run: { id: RUN }, detail: { draft: '  Here is your draft.  ', usage: {} } };
      },
      async cancel(companyId, runId, reason) {
        calls.cancel.push({ companyId, runId, reason });
        return { ok: true, run: { id: RUN } };
      },
    },
  };
}

function setup({ runtime = fakeRuntime(), paid = true, catalogue = new Map([[ASSISTANT_ROLE_ID, ROLE]]), ...rest } = {}) {
  const asked = [];
  const fallback = createAssistantModelFallback({
    runtimes: { forCompany: async (id) => (id === CO ? runtime : null) },
    catalogue: () => catalogue,
    access: { allowed: async (companyId, feature) => { asked.push(feature); return paid && companyId === CO; } },
    ...rest,
  });
  return { fallback, runtime, asked };
}

test('a paid business with the Assistant set up gets a trimmed draft from one bounded, tool-free run', async () => {
  const { fallback, runtime, asked } = setup();
  assert.deepEqual(await fallback.draft(CONTEXT, '  Draft a thank-you note  '), { kind: 'draft', text: 'Here is your draft.' });
  assert.deepEqual(asked, ['assistant']);
  assert.equal(runtime.calls.create.length, 1);
  const created = runtime.calls.create[0];
  assert.equal(created.companyId, CO);
  assert.deepEqual(created.budget, { maxTokens: 1200, maxToolCalls: 0 });
  assert.equal(created.team.coordinator, ASSISTANT_ROLE_ID);
  assert.deepEqual(created.team.members, [ASSISTANT_ROLE_ID]);
  assert.match(created.roleVersion, /^[0-9a-f]{16}$/);
  const { companyId, runId, input } = runtime.calls.start[0];
  assert.equal(companyId, CO);
  assert.equal(runId, RUN);
  assert.equal(input.prompt, 'Draft a thank-you note');
  assert.equal(input.maxOutputTokens, 400);
  assert.ok(!input.system.includes('{{'), 'placeholders are filled');
  assert.match(input.system, /cannot see or change the business's records/);
});

test('free plans, a missing role, no runtime or no model get unsupported without a run', async () => {
  for (const options of [
    { paid: false },
    { catalogue: new Map() },
    { catalogue: null },
    { runtime: null },
    { runtime: fakeRuntime({ model: null }) },
    { runtime: fakeRuntime({ scope: OTHER }) },
  ]) {
    const runtime = options.runtime === undefined ? fakeRuntime() : options.runtime;
    const { fallback } = setup({ ...options, runtime });
    assert.deepEqual(await fallback.draft(CONTEXT, 'Help me'), { kind: 'unsupported' });
    if (runtime) assert.equal(runtime.calls.create.length, 0);
  }
});

test('bad context or question is unsupported and checks nothing', async () => {
  const { fallback, runtime, asked } = setup();
  for (const [context, text] of [
    [null, 'x'],
    [{ ...CONTEXT, companyId: 'co-1' }, 'x'],
    [{ ...CONTEXT, actorId: '' }, 'x'],
    [CONTEXT, ''],
    [CONTEXT, '   '],
    [CONTEXT, 7],
    [CONTEXT, 'x'.repeat(257)],
  ]) {
    assert.deepEqual(await fallback.draft(context, text), { kind: 'unsupported' });
  }
  assert.equal(asked.length, 0);
  assert.equal(runtime.calls.create.length, 0);
});

test('a refusal before the model call cancels the queued run and answers unsupported', async () => {
  for (const reason of ['model_authorization_denied', 'model_not_configured', 'model_run_not_supported']) {
    const runtime = fakeRuntime({ start: () => ({ ok: false, reason, run: null }) });
    const { fallback } = setup({ runtime });
    assert.deepEqual(await fallback.draft(CONTEXT, 'Help me'), { kind: 'unsupported' });
    assert.deepEqual(runtime.calls.cancel, [{ companyId: CO, runId: RUN, reason: 'assistant_not_available' }]);
  }
});

test('an outage, spent budget, uncertain outcome or empty draft answers unavailable', async () => {
  for (const start of [
    () => ({ ok: false, reason: 'unavailable', run: { id: RUN } }),
    () => ({ ok: false, reason: 'budget_exhausted', run: { id: RUN } }),
    () => ({ ok: false, reason: 'outcome_uncertain', run: null }),
    () => ({ ok: true, run: { id: RUN }, detail: { draft: '   ' } }),
    () => ({ ok: true, run: { id: RUN } }),
    () => { throw new Error('boom'); },
  ]) {
    const runtime = fakeRuntime({ start });
    const { fallback } = setup({ runtime });
    assert.deepEqual(await fallback.draft(CONTEXT, 'Help me'), { kind: 'unavailable' });
    assert.equal(runtime.calls.cancel.length, 0);
  }
});

test('a failed run creation or plan check error answers unavailable', async () => {
  const runtime = fakeRuntime();
  runtime.engine.createRun = async () => ({ ok: false, reason: 'invalid_team', run: null });
  assert.deepEqual(await setup({ runtime }).fallback.draft(CONTEXT, 'Help me'), { kind: 'unavailable' });
  const throwing = createAssistantModelFallback({
    runtimes: { forCompany: async () => fakeRuntime() },
    catalogue: () => new Map([[ASSISTANT_ROLE_ID, ROLE]]),
    access: { allowed: async () => { throw new Error('db down'); } },
  });
  assert.deepEqual(await throwing.draft(CONTEXT, 'Help me'), { kind: 'unavailable' });
});

test('a long draft is cut to the limit', async () => {
  const runtime = fakeRuntime({ start: () => ({ ok: true, run: { id: RUN }, detail: { draft: 'y'.repeat(MAX_DRAFT_CHARS + 50) } }) });
  const answer = await setup({ runtime }).fallback.draft(CONTEXT, 'Help me');
  assert.equal(answer.kind, 'draft');
  assert.equal(answer.text.length, MAX_DRAFT_CHARS);
});

test('limits and configuration are checked', () => {
  const base = { runtimes: { forCompany: async () => null }, catalogue: () => undefined, access: { allowed: async () => false } };
  assert.throws(() => createAssistantModelFallback({ ...base, runtimes: undefined }), TypeError);
  assert.throws(() => createAssistantModelFallback({ ...base, access: undefined }), TypeError);
  assert.throws(() => createAssistantModelFallback({ ...base, maxOutputTokens: 0 }), TypeError);
  assert.throws(() => createAssistantModelFallback({ ...base, maxOutputTokens: 2049 }), TypeError);
  assert.throws(() => createAssistantModelFallback({ ...base, maxOutputTokens: 500, maxRunTokens: 400 }), TypeError);
});

test('the Workspace Assistant role holds no tools and can only assist', () => {
  assert.equal(assistantRole.id, ASSISTANT_ROLE_ID);
  assert.deepEqual(assistantRole.tools, []);
  assert.deepEqual(assistantRole.toolRisk, {});
  assert.equal(assistantRole.autonomy, 'assist');
  assert.deepEqual(assistantRole.channels, ['web']);
  assert.equal(assistantRole.companyScope, 'required');
});
