/**
 * Tests for server/workforce/runtime/provider-circuit.ts (ported from the Model Council donor).
 * Run: node --test --experimental-transform-types tests/workforce/provider-circuit.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ProviderCircuitBreaker } from '../../server/workforce/runtime/provider-circuit.ts';

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms) => { t += ms; } };
}

test('opens after the threshold of failures in a row and stays open for the cooldown', () => {
  const c = clock();
  const breaker = new ProviderCircuitBreaker({ failureThreshold: 3, cooldownMs: 60_000, now: c.now });
  breaker.recordFailure('openai');
  breaker.recordFailure('openai');
  assert.equal(breaker.allows('openai'), true, 'two failures stay under the threshold');
  breaker.recordFailure('openai');
  assert.equal(breaker.allows('openai'), false);
  assert.deepEqual(breaker.state('openai'), { failures: 3, openUntilMs: 1_060_000, updatedAtMs: 1_000_000 });
  c.advance(59_999);
  assert.equal(breaker.allows('openai'), false);
  c.advance(1);
  assert.equal(breaker.allows('openai'), true, 'probes are allowed once the cooldown ends');
});

test('after the cooldown one more failure opens it again, and a success clears it', () => {
  const c = clock();
  const breaker = new ProviderCircuitBreaker({ failureThreshold: 2, cooldownMs: 1_000, now: c.now });
  breaker.recordFailure('a');
  breaker.recordFailure('a');
  c.advance(1_000);
  assert.equal(breaker.allows('a'), true);
  breaker.recordFailure('a');
  assert.equal(breaker.allows('a'), false, 'failure history was kept through the cooldown');
  c.advance(1_000);
  breaker.recordSuccess('a');
  assert.equal(breaker.state('a'), null);
  breaker.recordFailure('a');
  assert.equal(breaker.allows('a'), true, 'a success resets the count');
});

test('providers are tracked apart, ids ignore case and spaces, and an empty id is always allowed', () => {
  const breaker = new ProviderCircuitBreaker({ failureThreshold: 1 });
  breaker.recordFailure(' OpenAI ');
  assert.equal(breaker.allows('openai'), false);
  assert.equal(breaker.allows('anthropic'), true);
  breaker.recordFailure('');
  assert.equal(breaker.allows(''), true);
  assert.equal(breaker.state(''), null);
});

test('filterAllowed keeps the order and drops open circuits', () => {
  const breaker = new ProviderCircuitBreaker({ failureThreshold: 1 });
  breaker.recordFailure('b');
  const chain = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(breaker.filterAllowed(chain, (p) => p.id).map((p) => p.id), ['a', 'c']);
});

test('bad options fall back to safe minimums', () => {
  const c = clock();
  const breaker = new ProviderCircuitBreaker({ failureThreshold: 0, cooldownMs: -5, now: c.now });
  breaker.recordFailure('x');
  assert.equal(breaker.allows('x'), false, 'threshold is at least 1');
  c.advance(1);
  assert.equal(breaker.allows('x'), true, 'cooldown is at least 1 ms');
});

test('state returns a copy that callers cannot change', () => {
  const breaker = new ProviderCircuitBreaker({ failureThreshold: 5 });
  breaker.recordFailure('x');
  const copy = breaker.state('x');
  copy.failures = 99;
  assert.equal(breaker.state('x').failures, 1);
});
