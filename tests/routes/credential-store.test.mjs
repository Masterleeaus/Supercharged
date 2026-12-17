// Licence: original TitanZero test code. No Mastra or VoltAgent source is copied.
// Issue #471 phase 5: every login secret goes through server/auth/credential-store.ts.
// These tests use a fake client that records each query. The real-database checks are in
// tests/postgres/tenant-postgres-credential-store.test.mjs (CI job tenant-postgres).
//
// Run: node --test --experimental-transform-types tests/routes/credential-store.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCredentialStore, LEGACY_LAYOUT } from '../../server/auth/credential-store.ts';

function fakeClient(responses = []) {
  const calls = [];
  return {
    calls,
    async query(text, params = []) {
      calls.push({ text: text.replace(/\s+/g, ' ').trim(), params });
      return responses.shift() ?? { rows: [], rowCount: 0 };
    },
  };
}

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

test('the store runs in the legacy layout on the tables the secrets live in today', () => {
  const store = createCredentialStore(fakeClient());
  assert.equal(store.layout, 'legacy');
  assert.deepEqual(LEGACY_LAYOUT, {
    passwords: { table: 'users', userId: 'id', hash: 'password' },
    otps: { table: 'otp_verifications' },
    refreshTokens: { table: 'refresh_tokens' },
  });
});

test('password hash: read by user id, missing user gives null, write bumps updated_at', async () => {
  const c = fakeClient([{ rows: [{ hash: '$2b$10$abc' }], rowCount: 1 }, { rows: [], rowCount: 0 }]);
  const store = createCredentialStore(c);
  assert.equal(await store.getPasswordHash('u1'), '$2b$10$abc');
  assert.equal(await store.getPasswordHash('u2'), null);
  assert.match(c.calls[0].text, /^SELECT password AS hash FROM users WHERE id = \$1 LIMIT 1$/);
  assert.deepEqual(c.calls[0].params, ['u1']);

  await store.setPasswordHash('u1', '$2b$10$new');
  assert.match(c.calls[2].text, /^UPDATE users SET password = \$2, updated_at = \(\$3::timestamptz AT TIME ZONE 'UTC'\) WHERE id = \$1$/);
  assert.equal(c.calls[2].params[0], 'u1');
  assert.equal(c.calls[2].params[1], '$2b$10$new');
  assert.ok(!Number.isNaN(Date.parse(c.calls[2].params[2])));
});

test('afterUserCreated writes nothing in the legacy layout', async () => {
  const c = fakeClient();
  await createCredentialStore(c).afterUserCreated('u1', 'hash');
  assert.equal(c.calls.length, 0);
});

test('emailed codes: count, insert, latest, attempts, verify, delete', async () => {
  const created = '2026-12-14 05:00:00';
  const c = fakeClient([
    { rows: [{ n: '2' }], rowCount: 1 },
    { rows: [], rowCount: 1 },
    { rows: [{ id: 'o1', email: 'a@example.com', otp_code: 'otp1$x', expires_at: new Date('2026-12-14T05:05:00Z'), attempts: 1, verified: false, created_at: created }], rowCount: 1 },
  ]);
  const store = createCredentialStore(c);
  const since = new Date('2026-12-14T04:55:00Z');
  assert.equal(await store.countOtpsSince('a@example.com', since), 2);
  assert.match(c.calls[0].text, /FROM otp_verifications WHERE email = \$1 AND created_at >= \(\$2::timestamptz AT TIME ZONE 'UTC'\)/);
  assert.deepEqual(c.calls[0].params, ['a@example.com', '2026-12-14T04:55:00.000Z']);

  await store.createOtp({ email: 'a@example.com', otpCode: 'otp1$x', expiresAt: new Date('2026-12-14T05:05:00Z') });
  assert.match(c.calls[1].text, /^INSERT INTO otp_verifications \(email, otp_code, expires_at, created_at\) VALUES \(\$1, \$2, \(\$3::timestamptz AT TIME ZONE 'UTC'\), \(now\(\) AT TIME ZONE 'UTC'\)\)$/);
  assert.deepEqual(c.calls[1].params, ['a@example.com', 'otp1$x', '2026-12-14T05:05:00.000Z']);

  const rec = await store.latestOtp('a@example.com', false);
  assert.match(c.calls[2].text, /WHERE email = \$1 AND verified = \$2 ORDER BY otp_verifications\.created_at DESC LIMIT 1$/);
  assert.match(c.calls[2].text, /\(expires_at AT TIME ZONE 'UTC'\) AS expires_at/);
  assert.deepEqual(c.calls[2].params, ['a@example.com', false]);
  assert.equal(rec.id, 'o1');
  assert.equal(rec.otpCode, 'otp1$x');
  assert.equal(rec.attempts, 1);
  assert.ok(rec.expiresAt instanceof Date && rec.createdAt instanceof Date);

  assert.equal(await store.latestOtp('b@example.com', true), null);

  assert.equal(await store.recordOtpFailure('o1', 'otp1$x'), null);
  assert.match(c.calls[4].text, /SET attempts = attempts \+ 1 WHERE id = \$1 AND otp_code = \$2 AND verified = false AND attempts < 3/);
  assert.equal(await store.markOtpVerified('o1', 'otp1$x'), false);
  assert.match(c.calls[5].text, /verified = true, otp_code = COALESCE\(\$3::text, otp_code\).*verified = false AND attempts < 3/);
  assert.equal(await store.markOtpVerified('o1', 'otp1$x', 'resethash'), false);
  assert.deepEqual(c.calls[6].params, ['o1', 'otp1$x', 'resethash']);
  await store.deleteOtpsForEmail('a@example.com');
  assert.match(c.calls[7].text, /^DELETE FROM otp_verifications WHERE email = \$1$/);
});

test('refresh tokens: insert, find valid, touch, bind company, end one, end by hash, end all, prune', async () => {
  const row = {
    id: 'r1', user_id: 'u1', token: 'h', expires_at: new Date('2026-12-21T00:00:00Z'), is_valid: true,
    last_used_at: null, created_at: new Date('2026-12-14T00:00:00Z'), company_id: null,
  };
  const c = fakeClient([{ rows: [], rowCount: 1 }, { rows: [row], rowCount: 1 }]);
  const store = createCredentialStore(c);

  await store.createRefreshToken({ userId: 'u1', token: 'h', expiresAt: new Date('2026-12-21T00:00:00Z'), userAgent: 'ua', companyId: 'c1' });
  assert.match(c.calls[0].text, /^INSERT INTO refresh_tokens \(user_id, token, expires_at, user_agent, ip_address, last_used_at, company_id, created_at\)/);
  assert.deepEqual(c.calls[0].params, ['u1', 'h', '2026-12-21T00:00:00.000Z', 'ua', null, null, 'c1']);

  const t = await store.findValidRefreshToken('h');
  assert.match(c.calls[1].text, /FROM refresh_tokens WHERE token = \$1 AND is_valid = true LIMIT 1$/);
  assert.deepEqual(t, {
    id: 'r1', userId: 'u1', token: 'h', expiresAt: new Date('2026-12-21T00:00:00Z'), isValid: true,
    lastUsedAt: null, createdAt: new Date('2026-12-14T00:00:00Z'), companyId: null,
  });
  assert.equal(await store.findValidRefreshToken('nope'), null);

  await store.touchRefreshToken('r1', new Date('2026-12-14T01:00:00Z'));
  assert.deepEqual(c.calls[3].params, ['r1', '2026-12-14T01:00:00.000Z']);
  await store.setRefreshTokenCompany('r1', 'c2');
  assert.match(c.calls[4].text, /^UPDATE refresh_tokens SET company_id = \$2 WHERE id = \$1$/);
  await store.invalidateRefreshToken('r1');
  assert.match(c.calls[5].text, /^DELETE FROM refresh_tokens WHERE id = \$1$/);
  await store.invalidateRefreshTokenByHash('h');
  assert.match(c.calls[6].text, /^DELETE FROM refresh_tokens WHERE token = \$1$/);
  await store.invalidateRefreshTokenByHash('h', 'u1');
  assert.match(c.calls[7].text, /^DELETE FROM refresh_tokens WHERE token = \$1 AND user_id = \$2$/);
  assert.deepEqual(c.calls[7].params, ['h', 'u1']);
  await store.invalidateAllRefreshTokensForUser('u1');
  assert.match(c.calls[8].text, /^DELETE FROM refresh_tokens WHERE user_id = \$1$/);
});

test('#471 phase 6: rotation replaces the old token in one statement and keeps it as a marker', async () => {
  const c = fakeClient([{ rows: [], rowCount: 1 }, { rows: [], rowCount: 0 }, { rows: [], rowCount: 1 }, { rows: [], rowCount: 1 }]);
  const store = createCredentialStore(c);
  const at = new Date('2026-12-14T02:00:00Z');
  const next = { userId: 'u1', token: 'h2', expiresAt: new Date('2027-01-13T00:00:00Z'), userAgent: 'ua', companyId: 'c1' };
  assert.equal(await store.rotateRefreshToken('r1', next, at), true);
  const sql = c.calls[0].text.replace(/\s+/g, ' ');
  assert.match(sql, /WITH replaced AS \( UPDATE refresh_tokens SET is_valid = false, last_used_at = \(\$2::timestamptz AT TIME ZONE 'UTC'\) WHERE id = \$1 AND is_valid = true RETURNING id \)/);
  assert.match(sql, /INSERT INTO refresh_tokens \(.*\) SELECT \$3, \$4, .* FROM replaced$/);
  assert.deepEqual(c.calls[0].params, ['r1', '2026-12-14T02:00:00.000Z', 'u1', 'h2', '2027-01-13T00:00:00.000Z', 'ua', null, 'c1']);
  // A token another request already replaced inserts nothing.
  assert.equal(await store.rotateRefreshToken('r1', next, at), false);

  await store.findRefreshTokenByHash('h1');
  assert.match(c.calls[2].text, /FROM refresh_tokens WHERE token = \$1 LIMIT 1$/);
  assert.doesNotMatch(c.calls[2].text, /is_valid = true/);
  await store.invalidateOtherRefreshTokensForUser('u1', 'keep');
  assert.match(c.calls[3].text, /^DELETE FROM refresh_tokens WHERE user_id = \$1 AND token <> \$2$/);
  assert.deepEqual(c.calls[3].params, ['u1', 'keep']);
});

test('pruning reports how many expired tokens it removed', async () => {
  const c = fakeClient([{ rows: [], rowCount: 3 }]);
  assert.equal(await createCredentialStore(c).deleteExpiredRefreshTokens(new Date('2026-12-14T00:00:00Z')), 3);
  assert.match(c.calls[0].text, /^DELETE FROM refresh_tokens WHERE expires_at < \(\$1::timestamptz AT TIME ZONE 'UTC'\)$/);
});

test('every value goes in as a parameter, never into the SQL text', async () => {
  const c = fakeClient();
  const store = createCredentialStore(c);
  const evil = "x'; DROP TABLE users; --";
  await store.getPasswordHash(evil);
  await store.setPasswordHash(evil, evil);
  await store.countOtpsSince(evil, new Date());
  await store.createOtp({ email: evil, otpCode: evil, expiresAt: new Date() });
  await store.latestOtp(evil, true);
  await store.deleteOtpsForEmail(evil);
  await store.findValidRefreshToken(evil);
  await store.invalidateRefreshTokenByHash(evil, evil);
  await store.invalidateAllRefreshTokensForUser(evil);
  for (const call of c.calls) assert.ok(!call.text.includes('DROP TABLE'), call.text);
});

test('the auth routes reach login secrets only through the store', () => {
  for (const rel of [
    'server/routes/auth-routes.ts',
    'server/routes/auth-account-routes.ts',
    'server/routes/auth-company-routes.ts',
    'server/routes/auth-session.ts',
    'server/routes/two-step-routes.ts',
  ]) {
    const src = read(rel);
    assert.ok(!/\brefreshTokens\b/.test(src), `${rel} still uses the refresh_tokens table directly`);
    assert.ok(!/\botpVerifications\b/.test(src), `${rel} still uses the otp_verifications table directly`);
    assert.ok(!/user\.password\b/.test(src), `${rel} still reads users.password directly`);
    assert.ok(!/set\(\{\s*password:/.test(src), `${rel} still writes users.password directly`);
  }
  const routes = read('server/routes/auth-routes.ts');
  assert.match(routes, /const passwordHash = await credentials\.getPasswordHash\(user\.id\);/);
  assert.match(routes, /await credentials\.resetPasswordWithProof\(/);
  assert.equal((routes.match(/await credentials\.afterUserCreated\(user\.id, hashedPassword\);/g) || []).length, 2);
  assert.match(routes, /const tokenRecord = await credentials\.findRefreshTokenByHash\(hashedToken\);/);
  assert.match(routes, /await credentials\.invalidateRefreshTokenByHash\(hashedToken\);/);
});

test('route context builds the store on the auth pool, which falls back to the main pool', () => {
  const common = read('server/routes/common.ts');
  assert.match(common, /credentials: CredentialStore;/);
  assert.match(common, /credentials: createCredentialStore\(authPool\),/);
  const db = read('server/db.ts');
  assert.match(db, /export const authPool = createAuthPool\(\);/);
  assert.match(db, /const mode = resolveAuthPoolMode\(process\.env\);/);
  assert.match(db, /if \(mode\.kind === 'shared'\) \{\s*\r?\n[^\n]*\r?\n\s*return pool;/);
  // The connection string is masked before it is logged.
  assert.match(db, /authUrl\.replace\(\/:\[\^:\]\+@\/, ':\*\*\*\*@'\)/);
});


test('reset claims exact proof and account and revokes in one statement', async () => {
  const c = fakeClient([{ rows: [{ id: 'u1' }], rowCount: 1 }, { rows: [], rowCount: 0 }]);
  const store = createCredentialStore(c);
  const input = { otpId: 'o1', email: 'a@example.com', userId: 'u1', proofHash: 'proof', passwordHash: 'new-hash' };
  assert.equal(await store.resetPasswordWithProof(input), true);
  assert.equal(await store.resetPasswordWithProof(input), false);
  assert.equal(c.calls.length, 2);
  assert.match(c.calls[0].text, /FOR UPDATE.*DELETE FROM otp_verifications o/);
  assert.match(c.calls[0].text, /o.id = \$1 AND o.email = \$2 AND o.otp_code = \$4 AND o.verified = true/);
  assert.match(c.calls[0].text, /interval '10 minutes'/);
  assert.match(c.calls[0].text, /EXISTS \(SELECT 1 FROM consumed\)/);
  assert.match(c.calls[0].text, /DELETE FROM refresh_tokens WHERE user_id IN \(SELECT id FROM changed\)/);
  assert.deepEqual(c.calls[0].params, ['o1','a@example.com','u1','proof','new-hash']);
});
