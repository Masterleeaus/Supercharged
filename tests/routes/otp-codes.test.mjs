/**
 * Tests for server/routes/otp-codes.ts, used by the email verification and password-reset code routes
 * in server/routes/auth-routes.ts (#471 phase 1).
 * Run: node --test --experimental-transform-types tests/routes/otp-codes.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateOtpCode, hashOtpCode, verifyOtpCode, OTP_HASH_PREFIX } from '../../server/routes/otp-codes.ts';

const env = { JWT_SECRET: 'test-secret' };

test('codes are six digits from 100000 to 999999', () => {
  for (let i = 0; i < 2000; i++) {
    const code = generateOtpCode();
    assert.match(code, /^\d{6}$/);
    assert.ok(Number(code) >= 100000 && Number(code) <= 999999);
  }
});

test('codes vary', () => {
  const seen = new Set(Array.from({ length: 200 }, generateOtpCode));
  assert.ok(seen.size > 190, `only ${seen.size} distinct codes in 200`);
});

test('stored value is a keyed hash, never the code itself', () => {
  const stored = hashOtpCode('a@example.com', '123456', env);
  assert.ok(stored.startsWith(OTP_HASH_PREFIX));
  assert.ok(!stored.includes('123456'));
  assert.notEqual(stored, hashOtpCode('a@example.com', '123456', { JWT_SECRET: 'other' }));
});

test('the right code for the right email is accepted, ignoring case and spaces in the email', () => {
  const stored = hashOtpCode('A@Example.com', '654321', env);
  assert.equal(verifyOtpCode({ email: 'a@example.com ', presented: '654321', stored, env }), true);
  assert.equal(verifyOtpCode({ email: 'a@example.com', presented: ' 654321 ', stored, env }), true);
  assert.equal(verifyOtpCode({ email: 'a@example.com', presented: 654321, stored, env }), true);
});

test('wrong code, other email, or junk input is refused', () => {
  const stored = hashOtpCode('a@example.com', '654321', env);
  assert.equal(verifyOtpCode({ email: 'a@example.com', presented: '654320', stored, env }), false);
  assert.equal(verifyOtpCode({ email: 'b@example.com', presented: '654321', stored, env }), false);
  for (const presented of [undefined, null, '', 654320, 1.5, {}, '65432', '6543210', 'abcdef']) {
    assert.equal(verifyOtpCode({ email: 'a@example.com', presented, stored, env }), false);
  }
  assert.equal(verifyOtpCode({ email: 'a@example.com', presented: '654321', stored: '', env }), false);
  assert.equal(verifyOtpCode({ email: 'a@example.com', presented: '654321', stored: null, env }), false);
});

test('a plain code stored before this change still verifies until it expires', () => {
  assert.equal(verifyOtpCode({ email: 'a@example.com', presented: '111222', stored: '111222', env }), true);
  assert.equal(verifyOtpCode({ email: 'a@example.com', presented: '111223', stored: '111222', env }), false);
});

test('a stored reset-token hash never passes as a code', () => {
  const resetHash = 'f'.repeat(64);
  assert.equal(verifyOtpCode({ email: 'a@example.com', presented: '123456', stored: resetHash, env }), false);
});

test('auth routes use the helper: no Math.random codes, no plain insert, no plain compare', () => {
  const src = readFileSync(new URL('../../server/routes/auth-routes.ts', import.meta.url), 'utf8');
  assert.ok(!/Math\.random/.test(src), 'Math.random still used in auth-routes.ts');
  assert.ok(!/otpRecord\.otpCode\s*!==/.test(src), 'plain code comparison still present');
  assert.equal((src.match(/otpCode: hashOtpCode\(email, otpCode\)/g) || []).length, 2);
  assert.equal((src.match(/verifyOtpCode\(\{ email, presented: otpCode, stored: otpRecord\.otpCode \}\)/g) || []).length, 2);
});
