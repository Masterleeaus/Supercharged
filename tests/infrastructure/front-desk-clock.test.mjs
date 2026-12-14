import test from 'node:test';
import assert from 'node:assert/strict';
import { freshTimestamp, sign, verifyRequestSignature, SIGNATURE_WINDOW_S } from '../../server/infrastructure/front-desk/contract.ts';

const now = 1800000000;
const secret = 'a'.repeat(64);
const nonce = 'b'.repeat(32);
const body = '{"synthetic":true}';
function headers(timestamp) {
 const value = String(timestamp);
 return {'x-tzfd-timestamp': value, 'x-tzfd-nonce': nonce, 'x-tzfd-signature': sign(secret, value, nonce, body)};
}

test('invalid verifier clocks fail closed for signed and entitlement requests', () => {
 for (const clock of [NaN, Infinity, -Infinity, now + 0.5, -1, Number.MAX_SAFE_INTEGER + 1]) {
  assert.equal(freshTimestamp(String(now), clock), false);
  assert.deepEqual(verifyRequestSignature(secret, headers(now), body, clock), {ok:false, reason:'stale'});
 }
 // A signed stale request must not be accepted when the clock is NaN.
 assert.deepEqual(verifyRequestSignature(secret, headers(now - 100000), body, NaN), {ok:false, reason:'stale'});
});

test('both freshness checks agree on exact window edges', () => {
 for (const offset of [-SIGNATURE_WINDOW_S - 1, -SIGNATURE_WINDOW_S, 0, SIGNATURE_WINDOW_S, SIGNATURE_WINDOW_S + 1]) {
  const timestamp = now + offset;
  const expected = Math.abs(offset) <= SIGNATURE_WINDOW_S;
  assert.equal(freshTimestamp(String(timestamp), now), expected);
  assert.equal(verifyRequestSignature(secret, headers(timestamp), body, now).ok, expected);
 }
});

test('clock hardening preserves HMAC and nonce validation', () => {
 assert.deepEqual(verifyRequestSignature(secret, headers(now), body + ' ', now), {ok:false, reason:'bad_signature'});
 assert.deepEqual(verifyRequestSignature(secret, {...headers(now), 'x-tzfd-nonce':'invalid'}, body, now), {ok:false, reason:'nonce_invalid'});
});
