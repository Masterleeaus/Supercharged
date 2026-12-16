import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { classifyRetry } from './support/offline-retry-policy.mjs';

const scope = { company: 'tenant-a', operation: 'op-1' };
const event = { ...scope, sequence: 1, attempt: 0, failure: 'pre-dispatch-transient', now: 1000 };
const policy = { maxAttempts: 5, baseDelay: 100, maxDelay: 250, deadline: 10000 };
const run = (e = {}, p = {}, prior = null) => classifyRetry(scope, { ...event, ...e }, { ...policy, ...p }, prior);
const prev = (disposition = 'retry-candidate', sequence = 1, attempt = 0) => ({ ...scope, sequence, attempt, disposition, observedAt: 1000, notBefore: disposition === 'retry-candidate' ? 1100 : null });

test('only proven pre-dispatch failure yields bounded candidate; explicit resume', () => {
  assert.deepEqual(run(), { disposition: 'retry-candidate', reason: 'verified-pre-dispatch-failure', resume: 'explicit-resume-and-recheck', notBefore: 1100 });
  assert.equal(run({ sequence: 4, attempt: 3, now: 1100 }, {}, prev('retry-candidate', 3, 2)).notBefore, 1350);
});
test('ambiguous and unknown effects require receipts even at deadline or exhaustion', () => {
  for (const failure of ['ambiguous-effect', 'unknown', 'unrecognized']) {
    const out = run({ failure }, { maxAttempts: 1, deadline: 0 });
    assert.equal(out.disposition, 'reconcile'); assert.equal(out.resume, 'authoritative-receipt'); assert.equal(out.notBefore, null);
  }
});
test('stale conflict, denial, exhaustion and deadline cannot retry', () => {
  assert.equal(run({ failure: 'stale-conflict' }).disposition, 'refresh');
  assert.equal(run({ failure: 'policy-denied' }).disposition, 'denied');
  assert.equal(run({}, { maxAttempts: 1 }).disposition, 'exhausted');
  assert.equal(run({}, { deadline: 1099 }).disposition, 'expired');
  assert.equal(run({ now: Number.MAX_SAFE_INTEGER - 10 }, { deadline: Number.MAX_SAFE_INTEGER }).disposition, 'expired');
});
test('wrong company or operation and missing prior proof fail closed', () => {
  assert.equal(run({ company: 'tenant-b' }).reason, 'scope-mismatch');
  assert.equal(run({ operation: 'op-2' }).reason, 'scope-mismatch');
  assert.equal(run({ sequence: 2, attempt: 1 }).reason, 'missing-prior');
  assert.equal(run({}, {}, { ...prev(), company: 'tenant-b' }).reason, 'invalid-prior');
});
test('duplicate, reordered or skipped events cannot produce retry recommendation', () => {
  assert.equal(run({}, {}, prev()).reason, 'duplicate-or-reordered');
  assert.equal(run({}, {}, prev('retry-candidate', 2, 1)).reason, 'duplicate-or-reordered');
  assert.equal(run({ sequence: 3, attempt: 2 }, {}, prev()).reason, 'noncontiguous-evidence');
  assert.equal(run({ sequence: 2, attempt: 0 }, {}, prev()).reason, 'noncontiguous-evidence');
});
test('terminal or reconciliation state is monotonic', () => {
  for (const disposition of ['reconcile', 'refresh', 'denied', 'exhausted', 'expired']) {
    assert.equal(run({ sequence: 2, attempt: 1 }, {}, prev(disposition)).reason, 'prior-terminal-or-reconciliation');
  }
});
test('reject malformed counts, clocks, limits, extra fields and accessors without coercion', () => {
  for (const attempt of [-1, NaN, Infinity, 0.5, '0', null, 33]) assert.equal(run({ attempt }).reason, 'invalid-input');
  for (const now of [NaN, Infinity, -1, Number.MAX_SAFE_INTEGER + 1]) assert.equal(run({ now }).reason, 'invalid-input');
  assert.equal(run({}, { baseDelay: 0 }).reason, 'invalid-input');
  assert.equal(run({}, { maxDelay: 10 }).reason, 'invalid-input');
  assert.equal(run({ extra: true }).reason, 'invalid-input');
  assert.equal(classifyRetry(scope, { ...event, get now() { throw Error('getter must not execute'); } }, policy).reason, 'invalid-input');
});
test('10k pure evaluations, stable results, no dispatch/model interface', t => {
  const expected = run(); const start = performance.now();
  for (let i = 0; i < 10000; i++) assert.deepEqual(run(), expected);
  t.diagnostic(`10000 evaluations: ${(performance.now() - start).toFixed(2)} ms; no model or dispatch dependency`);
});

test('durable timing must prevent clock regression and early retry even with next sequence', () => {
  const prior = prev();
  const next = { sequence: 2, attempt: 1 };
  assert.equal(run({ ...next, now: 800 }, {}, prior).reason, 'clock-regression');
  assert.equal(run({ ...next, now: 1099 }, {}, prior).reason, 'early-resume');
  assert.equal(run({ ...next, now: 1100 }, {}, prior).notBefore, 1300);
  assert.equal(run({ ...next, now: 1101 }, { baseDelay: 1, maxDelay: 1 }, prior).notBefore, 1102);
  for (const bad of [{ ...prior, observedAt: NaN }, { ...prior, notBefore: null }, { ...prior, notBefore: 999 }]) {
    assert.equal(run({ ...next, now: 1100 }, {}, bad).reason, 'invalid-prior');
  }
  const { notBefore: omitted, ...incomplete } = prior;
  assert.equal(omitted, 1100);
  assert.equal(run({ ...next, now: 1100 }, {}, incomplete).reason, 'invalid-prior');
});
test('unexpected early ambiguous effect still demands authoritative receipt', () => {
  const out = run({ sequence: 2, attempt: 1, now: 800, failure: 'ambiguous-effect' }, {}, prev());
  assert.equal(out.disposition, 'reconcile');
  assert.equal(out.resume, 'authoritative-receipt');
  assert.equal(out.notBefore, null);
});
