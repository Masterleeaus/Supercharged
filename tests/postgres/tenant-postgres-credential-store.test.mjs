// Licence: original TitanZero test code. No Mastra or VoltAgent source is copied.
// Issue #471 phase 5: server/auth/credential-store.ts against a real PostgreSQL (CI job tenant-postgres).
// The tables are built with the same columns production has. The session time zone is set away from
// UTC to show that every time is written and read as UTC, the way drizzle stores these columns.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createScratchDatabase, enabled } from './support/tenancy-migration-chain.mjs';
import { createCredentialStore } from '../../server/auth/credential-store.ts';

const SKIP = enabled ? false : 'set TENANT_PG_DISPOSABLE=true and TEST_DATABASE_URL (or TENANT_PG_INTEGRATION_URL)';

const DDL = `
CREATE TABLE users (id varchar PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE,
  password text NOT NULL, updated_at timestamp DEFAULT now());
CREATE TABLE otp_verifications (id varchar PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL,
  otp_code text NOT NULL, expires_at timestamp NOT NULL, attempts integer NOT NULL DEFAULT 0,
  verified boolean NOT NULL DEFAULT false, created_at timestamp NOT NULL DEFAULT now(), company_id uuid);
CREATE TABLE refresh_tokens (id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE, token text NOT NULL UNIQUE,
  expires_at timestamp NOT NULL, is_valid boolean NOT NULL DEFAULT true, user_agent text, ip_address text,
  last_used_at timestamp, created_at timestamp NOT NULL DEFAULT now(), company_id uuid);
INSERT INTO users (id, email, password) VALUES ('u1', 'a@example.com', 'hash-old');`;

async function withStore(timeZone, fn) {
  const scratch = await createScratchDatabase();
  const client = new pg.Client({ connectionString: scratch.url });
  await client.connect();
  try {
    await client.query(DDL);
    await client.query(`SET TIME ZONE '${timeZone}'`);
    await fn(createCredentialStore(client), client, scratch.url);
  } finally {
    await client.end();
    await scratch.drop();
  }
}

for (const zone of ['America/New_York', 'Australia/Melbourne', 'UTC']) {
  test(`login secrets round trip with the session in ${zone}`, { skip: SKIP }, async () => {
    await withStore(zone, async (store, client) => {
      assert.equal(await store.getPasswordHash('u1'), 'hash-old');
      await store.setPasswordHash('u1', 'hash-new');
      assert.equal(await store.getPasswordHash('u1'), 'hash-new');
      assert.equal(await store.getPasswordHash('missing'), null);

      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
      await store.createOtp({ email: 'a@example.com', otpCode: 'otp1$x', expiresAt });
      assert.equal(await store.countOtpsSince('a@example.com', new Date(Date.now() - 60 * 1000)), 1);
      assert.equal(await store.countOtpsSince('a@example.com', new Date(Date.now() + 60 * 1000)), 0);
      const otp = await store.latestOtp('a@example.com', false);
      assert.ok(Math.abs(otp.expiresAt.getTime() - expiresAt.getTime()) < 1000);
      assert.ok(Math.abs(otp.createdAt.getTime() - Date.now()) < 60 * 1000);
      assert.equal(await store.recordOtpFailure(otp.id, otp.otpCode), 1);
      assert.equal(await store.recordOtpFailure(otp.id, otp.otpCode), 2);
      assert.equal((await store.latestOtp('a@example.com', false)).attempts, 2);
      assert.equal(await store.markOtpVerified(otp.id, otp.otpCode, 'reset-hash'), true);
      assert.equal((await store.latestOtp('a@example.com', true)).otpCode, 'reset-hash');
      assert.equal(await store.latestOtp('a@example.com', false), null);
      await store.deleteOtpsForEmail('a@example.com');
      assert.equal(await store.latestOtp('a@example.com', true), null);

      const tokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await store.createRefreshToken({ userId: 'u1', token: 'h1', expiresAt: tokenExpiry, userAgent: 'ua', lastUsedAt: new Date() });
      await store.createRefreshToken({ userId: 'u1', token: 'h2', expiresAt: new Date(Date.now() - 1000) });
      const found = await store.findValidRefreshToken('h1');
      assert.equal(found.userId, 'u1');
      assert.ok(Math.abs(found.expiresAt.getTime() - tokenExpiry.getTime()) < 1000);
      assert.ok(found.lastUsedAt instanceof Date);
      assert.equal(found.companyId, null);

      const company = '11111111-1111-1111-1111-111111111111';
      await store.setRefreshTokenCompany(found.id, company);
      assert.equal((await store.findValidRefreshToken('h1')).companyId, company);
      await store.touchRefreshToken(found.id);

      await store.invalidateRefreshTokenByHash('h1', 'someone-else');
      assert.ok(await store.findValidRefreshToken('h1'), 'another user cannot end the token');
      await store.invalidateRefreshTokenByHash('h1', 'u1');
      assert.equal(await store.findValidRefreshToken('h1'), null);

      assert.equal(await store.findRefreshTokenByHash('h1'), null, 'ending a token deletes it');
      assert.equal(await store.deleteExpiredRefreshTokens(), 1);

      // #471 phase 6: rotation keeps the replaced row as a marker and inserts the new one.
      await store.createRefreshToken({ userId: 'u1', token: 'h3', expiresAt: tokenExpiry });
      const h3 = await store.findValidRefreshToken('h3');
      const rotatedAt = new Date();
      assert.equal(await store.rotateRefreshToken(h3.id, { userId: 'u1', token: 'h4', expiresAt: tokenExpiry, companyId: company }, rotatedAt), true);
      assert.equal(await store.rotateRefreshToken(h3.id, { userId: 'u1', token: 'h5', expiresAt: tokenExpiry }, rotatedAt), false, 'a replaced token cannot be replaced twice');
      const old = await store.findRefreshTokenByHash('h3');
      assert.equal(old.isValid, false);
      assert.ok(Math.abs(old.lastUsedAt.getTime() - rotatedAt.getTime()) < 1000, 'replaced time is stored as UTC');
      const h4 = await store.findValidRefreshToken('h4');
      assert.equal(h4.companyId, company);
      assert.ok(Math.abs(h4.expiresAt.getTime() - tokenExpiry.getTime()) < 1000);
      assert.equal(await store.findRefreshTokenByHash('h5'), null);

      await store.createRefreshToken({ userId: 'u1', token: 'h6', expiresAt: tokenExpiry });
      await store.invalidateOtherRefreshTokensForUser('u1', 'h6');
      let left = await client.query('SELECT token FROM refresh_tokens ORDER BY token');
      assert.deepEqual(left.rows, [{ token: 'h6' }]);
      await store.invalidateAllRefreshTokensForUser('u1');
      left = await client.query('SELECT token FROM refresh_tokens');
      assert.deepEqual(left.rows, []);
      await store.createRefreshToken({ userId: 'u1', token: 'h7', expiresAt: tokenExpiry });

      // Stored values are UTC whatever the session zone.
      const stored = await client.query(
        `SELECT extract(epoch FROM (now() AT TIME ZONE 'UTC') - created_at) AS drift FROM refresh_tokens`);
      assert.ok(Math.abs(Number(stored.rows[0].drift)) < 60);
    });
  });
}


test('concurrent credential claims and password recovery are atomic', { skip: SKIP }, async () => {
  await withStore('UTC', async (store, client, url) => {
    const second = new pg.Client({ connectionString: url });
    await second.connect();
    try {
      const other = createCredentialStore(second);
      const email = 'a@example.com';
      const expiry = new Date(Date.now() + 300000);
      await store.createOtp({email, otpCode:'code-a', expiresAt:expiry});
      let otp = await store.latestOtp(email,false);
      assert.equal(await store.recordOtpFailure(otp.id,'wrong-hash'),null);
      const increments = await Promise.all([store.recordOtpFailure(otp.id,otp.otpCode),other.recordOtpFailure(otp.id,otp.otpCode)]);
      assert.deepEqual(increments.sort(),[1,2]);
      assert.equal(await other.recordOtpFailure(otp.id,otp.otpCode),3);
      assert.equal(await store.recordOtpFailure(otp.id,otp.otpCode),null);
      assert.equal(await other.markOtpVerified(otp.id,otp.otpCode,'not-issued'),false);
      await store.deleteOtpsForEmail(email);
      await store.createOtp({email, otpCode:'code-b', expiresAt:expiry});
      otp = await store.latestOtp(email,false);
      const claims = await Promise.all([store.markOtpVerified(otp.id,otp.otpCode,'proof-a'),other.markOtpVerified(otp.id,otp.otpCode,'proof-b')]);
      assert.equal(claims.filter(Boolean).length,1);
      const proof = claims[0]?'proof-a':'proof-b';
      await store.createRefreshToken({userId:'u1',token:'session-before-reset',expiresAt:expiry});
      const input = {otpId:otp.id,email,userId:'u1',proofHash:proof,passwordHash:'new-a'};
      assert.equal(await store.resetPasswordWithProof({...input,proofHash:'incorrect'}),false);
      await client.query("CREATE FUNCTION reject_reset() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test reset failure'; END $$; CREATE TRIGGER reject_reset BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION reject_reset();");
      await assert.rejects(store.resetPasswordWithProof(input),/test reset failure/);
      assert.equal((await store.latestOtp(email,true)).otpCode,proof);
      assert.ok(await store.findValidRefreshToken('session-before-reset'));
      assert.equal(await store.getPasswordHash('u1'),'hash-old');
      await client.query('DROP TRIGGER reject_reset ON users; DROP FUNCTION reject_reset();');
      const outcomes = await Promise.all([store.resetPasswordWithProof(input),other.resetPasswordWithProof({...input,passwordHash:'new-b'})]);
      assert.equal(outcomes.filter(Boolean).length,1);
      assert.equal(await store.getPasswordHash('u1'),outcomes[0]?'new-a':'new-b');
      assert.equal(await store.latestOtp(email,true),null);
      assert.equal(await store.findValidRefreshToken('session-before-reset'),null);
      assert.equal(await store.resetPasswordWithProof(input),false);
    } finally { await second.end(); }
  });
});


test('signup proof is purpose-bound, expires, and can be consumed once across connections', { skip: SKIP }, async () => {
  await withStore('UTC', async (store, client, url) => {
    const second = new pg.Client({ connectionString: url });
    await second.connect();
    try {
      const other = createCredentialStore(second);
      const email = 'fresh@example.test', proof = 'signup1$' + 'a'.repeat(64);
      await store.createOtp({email, otpCode:'signup-code', expiresAt:new Date(Date.now()+300000)});
      const otp = await store.latestOtp(email,false);
      assert.equal(await store.consumeSignupProof(otp.id,email,proof),false);
      assert.equal(await store.markOtpVerified(otp.id,otp.otpCode,proof),true);
      assert.equal(await store.consumeSignupProof(otp.id,'other@example.test',proof),false);
      assert.equal(await store.consumeSignupProof(otp.id,email,'a'.repeat(64)),false);
      const results = await Promise.all([store.consumeSignupProof(otp.id,email,proof),other.consumeSignupProof(otp.id,email,proof)]);
      assert.equal(results.filter(Boolean).length,1);
      assert.equal(await store.latestOtp(email,true),null);
      await store.createOtp({email,otpCode:'signup-code',expiresAt:new Date(Date.now()+300000)});
      const expired = await store.latestOtp(email,false);
      assert.equal(await store.markOtpVerified(expired.id,expired.otpCode,proof),true);
      await client.query("UPDATE otp_verifications SET expires_at = (now() AT TIME ZONE 'UTC') - interval '1 minute' WHERE id = $1",[expired.id]);
      assert.equal(await store.consumeSignupProof(expired.id,email,proof),false);
    } finally { await second.end(); }
  });
});
