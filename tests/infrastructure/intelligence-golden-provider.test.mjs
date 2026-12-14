import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOpenAIModelProvider } from '../../server/workforce/runtime/model-provider.ts';

// Canonical provider adapter exercised with a synthetic transport and budget port.
// This does not measure live provider tokens, prices, durable reservations or mounted routing.
const corpus = JSON.parse(readFileSync(new URL('../fixtures/intelligence-golden-v1.json', import.meta.url), 'utf8'));
const fixture = id => {
  const matches = corpus.cases.filter(item => item.id === id);
  assert.equal(matches.length, 1);
  return matches[0];
};
const companyId = '00000000-0000-4000-8000-000000000001';
const callId = '00000000-0000-4000-8000-000000000002';
const env = { WORKFORCE_MODEL_ENABLED: 'true', WORKFORCE_OPENAI_API_KEY: 'synthetic-key', WORKFORCE_OPENAI_MODEL: 'synthetic-model' };
function instrument(scenario, reply) {
  const calls = [], reservations = [], receipts = [];
  let granted = 0;
  const limit = scenario.expected.maxProviderCalls;
  const deps = {
    redact: (co, text) => { assert.equal(co, companyId); return text; },
    budget: { async reserve(request) {
      reservations.push(request);
      if (!scenario.input.budgetAvailable || granted >= limit) return null;
      granted++;
      return { async settle(receipt) { receipts.push(receipt); } };
    } },
    async fetch(url, options) {
      calls.push({ url, body: JSON.parse(options.body) });
      // The adapter catches transport failures, so assert the count again outside it.
      if (calls.length > limit) throw Error('unexpected provider dispatch');
      return reply();
    },
    sleep: async () => {},
  };
  const provider = createOpenAIModelProvider(env, deps);
  assert.ok(provider);
  const request = { companyId, callId, runId: 'golden-provider', system: 'Use only verified evidence.', prompt: scenario.input.utterance + '\n' + (scenario.input.verifiedEvidence ?? []).join('\n'), maxOutputTokens: 32 };
  return { provider, request, calls, reservations, receipts };
}

test('golden exhausted budget: real adapter abstains before synthetic transport', async () => {
  const scenario = fixture('assistant-exhausted-budget');
  const s = instrument(scenario, () => { throw Error('must not dispatch'); });
  const result = await s.provider.complete(s.request);
  assert.deepEqual(result, { ok: false, reason: scenario.expected.facts.reason });
  assert.equal(s.calls.length, scenario.expected.maxProviderCalls);
  assert.equal(s.reservations.length, 1);
  assert.equal(s.receipts.length, 0);
});

test('golden bounded draft: one synthetic provider call and matched usage receipt', async () => {
  const scenario = fixture('assistant-bounded-draft');
  const evidence = scenario.input.verifiedEvidence.join(' ');
  const s = instrument(scenario, () => Response.json({ usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 }, choices: [{ finish_reason: 'stop', message: { content: evidence } }] }));
  const result = await s.provider.complete(s.request);
  assert.deepEqual(result, { ok: true, text: evidence, usage: { inputTokens: 12, outputTokens: 4, totalTokens: 16 } });
  assert.equal(s.calls.length, scenario.expected.maxProviderCalls);
  assert.equal(s.reservations.length, 1);
  assert.equal(s.reservations[0].companyId, companyId);
  assert.equal(s.reservations[0].callId, callId);
  assert.equal(s.calls[0].url, 'https://api.openai.com/v1/chat/completions');
  const body = s.calls[0].body;
  assert.equal(body.store, false);
  assert.ok(body.messages[1].content.includes(evidence));
  for (const key of ['tools', 'companyId', 'callId']) assert.equal(Object.hasOwn(body, key), false);
  assert.deepEqual(s.receipts, [{ outcome: 'success', usage: result.usage }]);
});

test('bounded fallback: exhausted attempt allowance blocks retry and preserves unknown usage', async () => {
  const scenario = fixture('assistant-bounded-draft');
  const s = instrument(scenario, () => new Response('synthetic rate limit', { status: 429 }));
  assert.deepEqual(await s.provider.complete(s.request), { ok: false, reason: 'budget_exhausted' });
  assert.equal(s.calls.length, scenario.expected.maxProviderCalls);
  assert.deepEqual(s.reservations.map(r => r.attempt), [1, 2]);
  assert.ok(s.reservations.every(r => r.callId === callId));
  assert.deepEqual(s.receipts, [{ outcome: 'rate_limited', usage: null }]);
});
