/**
 * Internal service tokens (#194): validation, expiry, audience, revocation, replay, tenant binding
 * and least privilege. Pure: no network or database.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  issueServiceToken,
  verifyServiceToken,
  parseServiceKeyRing,
  parseRevokedKids,
  validateServicePolicy,
  createMemoryReplayStore,
  MAX_TTL_SECONDS,
  SIGNING_PURPOSE,
  ServiceTokenError,
} from '../../server/infrastructure/service-auth/service-token.ts';
import {
  requireServiceToken,
  loadServiceTokenConfig,
  SERVICE_TOKEN_HEADER,
} from '../../server/infrastructure/service-auth/require-service-token.ts';

const KEY_A = 'a1'.repeat(32);
const KEY_B = 'b2'.repeat(32);
const COMPANY = '11111111-1111-4111-8111-111111111111';
const OTHER_COMPANY = '22222222-2222-4222-8222-222222222222';
const NOW = 1_800_000_000;
const POLICY = Object.freeze({
  'booking-worker': { 'supercharged-api': ['bookings.read', 'bookings.write'] },
  'front-desk-service': { 'supercharged-api': ['frontdesk.ai'] },
});

const ring = (raw = `k2=${KEY_B},k1=${KEY_A}`) => parseServiceKeyRing(raw);
let counter = 0;
const nextId = () => `token-id-${String(++counter).padStart(16, '0')}`;

function issue(overrides = {}) {
  return issueServiceToken({
    ring: ring(),
    policy: POLICY,
    issuer: 'booking-worker',
    audience: 'supercharged-api',
    scopes: ['bookings.read'],
    companyId: COMPANY,
    nowSeconds: NOW,
    tokenId: nextId,
    ...overrides,
  });
}

function verify(token, overrides = {}) {
  return verifyServiceToken({
    token,
    ring: ring(),
    policy: POLICY,
    audience: 'supercharged-api',
    requiredScope: 'bookings.read',
    nowSeconds: NOW + 5,
    replay: createMemoryReplayStore({ nowSeconds: () => NOW + 5 }),
    ...overrides,
  });
}

/** Signs any payload with a real key, to test claim checks that come after the signature. */
function forge(claims, keyHex = KEY_B) {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const input = `st1.${payload}`;
  const sig = createHmac('sha256', Buffer.from(keyHex, 'hex')).update(`${SIGNING_PURPOSE}\n${input}`).digest('base64url');
  return `${input}.${sig}`;
}

const baseClaims = () => ({
  v: 1, kid: 'k2', iss: 'booking-worker', aud: 'supercharged-api', scope: ['bookings.read'],
  cid: COMPANY, iat: NOW, exp: NOW + 60, jti: nextId(),
});

test('a valid token verifies and carries the company, issuer and scopes', async () => {
  const result = await verify(issue({ userId: 'user_7' }));
  assert.equal(result.ok, true);
  assert.equal(result.claims.cid, COMPANY);
  assert.equal(result.claims.iss, 'booking-worker');
  assert.equal(result.claims.uid, 'user_7');
  assert.deepEqual(result.claims.scope, ['bookings.read']);
  assert.equal(result.claims.kid, 'k2', 'the first key in the ring signs');
});

test('a token for another audience is refused', async () => {
  const policy = { 'booking-worker': { 'supercharged-api': ['bookings.read'], 'sorted-module': ['bookings.read'] } };
  const token = issue({ policy, audience: 'sorted-module' });
  assert.deepEqual(await verify(token, { policy }), { ok: false, reason: 'wrong_audience' });
});

test('expired, future and over-long tokens are refused', async () => {
  const token = issue({ ttlSeconds: 60 });
  assert.equal((await verify(token, { nowSeconds: NOW + 60 + 31 })).reason, 'expired');
  assert.equal((await verify(issue({ nowSeconds: NOW + 120 }))).reason, 'not_yet_valid');
  assert.equal((await verify(forge({ ...baseClaims(), exp: NOW + MAX_TTL_SECONDS + 1 }))).reason, 'lifetime_too_long');
  assert.throws(() => issue({ ttlSeconds: MAX_TTL_SECONDS + 1 }), (e) => e instanceof ServiceTokenError && e.code === 'ttl_invalid');
});

test('invalid clocks cannot issue or validate a token or spend its replay id', async () => {
  const token = issue();
  const replay = createMemoryReplayStore({ nowSeconds: () => NOW + 5 });
  for (const nowSeconds of [NaN, Infinity, -Infinity, 0, -1, NOW + 0.5, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => issue({ nowSeconds }), (e) => e.code === 'clock_invalid');
    assert.deepEqual(await verify(token, { nowSeconds, replay }), { ok: false, reason: 'invalid_clock' });
  }
  assert.equal((await verify(token, { replay })).ok, true, 'invalid verifier clocks never spend the id');
});

test('signed claims with unsafe or nonpositive times are refused', async () => {
  for (const times of [
    { iat: 0, exp: 60 },
    { iat: -1, exp: 59 },
    { iat: NOW + 0.5, exp: NOW + 60 },
    { iat: NOW, exp: Number.MAX_SAFE_INTEGER },
    { iat: Number.MAX_SAFE_INTEGER + 1, exp: Number.MAX_SAFE_INTEGER + 10 },
  ]) {
    assert.equal((await verify(forge({ ...baseClaims(), ...times }))).reason, 'bad_claims');
  }
});

test('the documented clock skew and expiration boundary are preserved', async () => {
  const token = issue({ ttlSeconds: 60 });
  assert.equal((await verify(token, { nowSeconds: NOW - 30 })).ok, true);
  assert.equal((await verify(token, { nowSeconds: NOW - 31 })).reason, 'not_yet_valid');
  assert.equal((await verify(token, { nowSeconds: NOW + 89 })).ok, true);
  assert.equal((await verify(token, { nowSeconds: NOW + 90 })).reason, 'expired');
});

test('a broken replay clock fails closed without clearing or adding records', async () => {
  let now = NOW;
  const store = createMemoryReplayStore({ nowSeconds: () => now });
  const id = 'a'.repeat(22);
  assert.equal(await store.useOnce(id, NOW + 60), true);
  for (const invalid of [NaN, Infinity, -1, NOW + 0.5]) {
    now = invalid;
    await assert.rejects(store.useOnce('b'.repeat(22), NOW + 60), (e) => e.code === 'replay_clock_invalid');
  }
  now = NOW;
  assert.equal(await store.useOnce(id, NOW + 60), false);
  assert.equal(await store.useOnce('b'.repeat(22), NOW + 60), true);
  await assert.rejects(store.useOnce('c'.repeat(22), NOW), (e) => e.code === 'replay_clock_invalid');
});

test('a changed payload or signature is refused', async () => {
  const token = issue();
  const [p, payload, sig] = token.split('.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  const tampered = Buffer.from(JSON.stringify({ ...claims, cid: OTHER_COMPANY })).toString('base64url');
  assert.equal((await verify(`${p}.${tampered}.${sig}`)).reason, 'bad_signature');
  assert.equal((await verify(`${p}.${payload}.${sig.slice(0, -2)}AA`)).reason, 'bad_signature');
  assert.equal((await verify(forge(baseClaims(), 'c3'.repeat(32)))).reason, 'bad_signature');
  assert.equal((await verify('not-a-token')).reason, 'malformed');
  assert.equal((await verify(`st1.${payload}`)).reason, 'malformed');
});

test('unknown and revoked keys are refused, and an old key still verifies after rotation', async () => {
  const signedWithOld = issue({ ring: ring(`k1=${KEY_A}`) });
  assert.equal((await verify(signedWithOld)).ok, true, 'k1 is still in the ring');
  assert.equal((await verify(signedWithOld, { revokedKids: parseRevokedKids('k1') })).reason, 'revoked_key');
  assert.equal((await verify(signedWithOld, { ring: ring(`k2=${KEY_B}`) })).reason, 'unknown_key');
});

test('least privilege: issuing refuses scopes the policy does not grant', () => {
  assert.throws(() => issue({ scopes: ['frontdesk.ai'] }), (e) => e.code === 'scope_not_granted');
  assert.throws(() => issue({ issuer: 'unknown-service' }), (e) => e.code === 'scope_not_granted');
  assert.throws(() => issue({ scopes: [] }), (e) => e.code === 'scope_invalid');
});

test('taking a grant out of the policy revokes live tokens', async () => {
  const token = issue();
  const narrower = { 'booking-worker': { 'supercharged-api': ['bookings.write'] } };
  assert.equal((await verify(token, { policy: narrower })).reason, 'not_granted');
  assert.equal((await verify(token, { policy: {} })).reason, 'not_granted');
});

test('a token without the route scope is refused', async () => {
  assert.equal((await verify(issue(), { requiredScope: 'bookings.write' })).reason, 'missing_scope');
});

test('a token cannot be used twice, and a refused token does not spend its id', async () => {
  const replay = createMemoryReplayStore({ nowSeconds: () => NOW + 5 });
  const token = issue();
  assert.equal((await verify(token, { replay, audience: 'other-api' })).reason, 'wrong_audience');
  assert.equal((await verify(token, { replay })).ok, true, 'the earlier refusal did not burn the id');
  assert.equal((await verify(token, { replay })).reason, 'replayed');
});

test('the replay store refuses new ids when full and forgets expired ones', async () => {
  let now = NOW;
  const store = createMemoryReplayStore({ nowSeconds: () => now, maxEntries: 1 });
  assert.equal(await store.useOnce('a'.repeat(22), NOW + 10), true);
  assert.equal(await store.useOnce('b'.repeat(22), NOW + 10), false, 'full: fails closed');
  now = NOW + 11;
  assert.equal(await store.useOnce('b'.repeat(22), NOW + 20), true, 'expired entry was swept');
});

test('claims with extra fields, a bad company or a key id mismatch are refused', async () => {
  assert.equal((await verify(forge({ ...baseClaims(), admin: true }))).reason, 'bad_claims');
  assert.equal((await verify(forge({ ...baseClaims(), cid: 'not-a-company' }))).reason, 'bad_claims');
  assert.equal((await verify(forge({ ...baseClaims(), v: 2 }))).reason, 'bad_claims');
  assert.equal((await verify(forge({ ...baseClaims(), kid: 'k1' }, KEY_B))).reason, 'bad_signature');
});

test('key ring and policy settings fail at startup when wrong', () => {
  assert.equal(parseServiceKeyRing(undefined), null);
  assert.equal(parseServiceKeyRing('  '), null);
  for (const [raw, code] of [
    ['k1', 'key_entry_malformed'],
    ['K1=' + KEY_A, 'key_id_invalid'],
    ['k1=abcd', 'key_too_short_or_not_hex'],
    ['k1=' + 'zz'.repeat(32), 'key_too_short_or_not_hex'],
    [`k1=${KEY_A},k1=${KEY_B}`, 'key_id_duplicate'],
  ]) {
    assert.throws(() => parseServiceKeyRing(raw), (e) => e.code === code && !e.message.includes(KEY_A), raw);
  }
  assert.throws(() => validateServicePolicy({ 'a-svc': { 'a-svc': ['x.read'] } }), (e) => e.code === 'policy_self_audience');
  assert.throws(() => validateServicePolicy({ 'a-svc': { 'b-svc': [] } }), (e) => e.code === 'policy_scope_invalid');
  assert.throws(() => loadServiceTokenConfig({ SERVICE_TOKEN_KEYS: `k1=${KEY_A}`, SERVICE_TOKEN_REVOKED_KIDS: 'k1' }),
    (e) => e.code === 'active_key_revoked');
  assert.equal(loadServiceTokenConfig({}), null);
});

// ---- route guard ----

function fakeReq({ token, headers = {}, query, body } = {}) {
  const all = { ...headers };
  if (token !== undefined) all[SERVICE_TOKEN_HEADER] = token;
  return { header: (n) => all[n.toLowerCase()], query, body };
}
function fakeRes() {
  const res = { statusCode: 0, body: undefined };
  res.status = (code) => { res.statusCode = code; return { json: (b) => { res.body = b; } }; };
  return res;
}

function guard(overrides = {}) {
  const receipts = [];
  const handler = requireServiceToken({
    config: loadServiceTokenConfig({ SERVICE_TOKEN_KEYS: `k2=${KEY_B},k1=${KEY_A}` }),
    policy: POLICY,
    audience: 'supercharged-api',
    scope: 'bookings.read',
    replay: createMemoryReplayStore({ nowSeconds: () => NOW + 5 }),
    nowSeconds: () => NOW + 5,
    isMember: async (userId, companyId) => userId === 'user_7' && companyId === COMPANY,
    receipt: (r) => receipts.push(r),
    ...overrides,
  });
  return { handler, receipts };
}

async function run(handler, req) {
  const res = fakeRes();
  let nexted = false;
  await handler(req, res, () => { nexted = true; });
  return { res, nexted, req };
}

test('guard: allowed call sets the service context from the token', async () => {
  const { handler, receipts } = guard();
  const token = issue({ userId: 'user_7' });
  const { nexted, req } = await run(handler, fakeReq({ token, body: { companyId: COMPANY } }));
  assert.equal(nexted, true);
  assert.equal(req.serviceAuth.companyId, COMPANY);
  assert.equal(req.serviceAuth.userId, 'user_7');
  assert.equal(receipts[0].outcome, 'allowed');
  assert.ok(!JSON.stringify(receipts).includes(token.split('.')[2]), 'receipt holds no token');
});

test('guard: a company id in the request that differs from the token is refused', async () => {
  for (const req of [
    fakeReq({ token: issue(), headers: { 'x-company-id': OTHER_COMPANY } }),
    fakeReq({ token: issue(), query: { company_id: OTHER_COMPANY } }),
    fakeReq({ token: issue(), body: { tenantId: OTHER_COMPANY } }),
  ]) {
    const { handler } = guard();
    const { res, nexted } = await run(handler, req);
    assert.equal(nexted, false);
    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.body, { error: 'company_mismatch' });
  }
});

test('guard: a named user must still be a member; requireUser refuses tokens without one', async () => {
  let r = await run(guard().handler, fakeReq({ token: issue({ userId: 'user_8' }) }));
  assert.equal(r.res.statusCode, 403);
  assert.deepEqual(r.res.body, { error: 'not_a_member' });
  r = await run(guard({ requireUser: true }).handler, fakeReq({ token: issue() }));
  assert.deepEqual(r.res.body, { error: 'user_required' });
});

test('guard: every token fault gets the same 401; the receipt keeps the reason', async () => {
  const { handler, receipts } = guard();
  const answers = [];
  for (const token of [undefined, 'junk', issue({ ttlSeconds: 1, nowSeconds: NOW - 100 })]) {
    const { res } = await run(handler, fakeReq({ token }));
    answers.push([res.statusCode, res.body.error]);
  }
  assert.deepEqual(answers, Array(3).fill([401, 'service_token_invalid']));
  assert.deepEqual(receipts.map((r) => r.reason), ['missing', 'malformed', 'expired']);
});

test('guard: switched off without keys, and fails closed when a store breaks', async () => {
  let r = await run(guard({ config: null }).handler, fakeReq({ token: issue() }));
  assert.deepEqual([r.res.statusCode, r.res.body.error], [503, 'service_auth_disabled']);
  const broken = { useOnce: async () => { throw new Error('db down'); } };
  r = await run(guard({ replay: broken }).handler, fakeReq({ token: issue() }));
  assert.deepEqual([r.res.statusCode, r.res.body.error, r.nexted], [503, 'service_auth_unavailable', false]);
});

test('guard: a user sign-in token in the service header is refused', async () => {
  // Built at run time so the secret scanner does not read a sign-in-token-shaped literal.
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jwtLike = [part({ alg: 'HS256' }), part({ userId: 'u1' }), 'c2lnbmF0dXJl'].join('.');
  const { res } = await run(guard().handler, fakeReq({ token: jwtLike }));
  assert.equal(res.statusCode, 401);
});

test('guard: rejects empty and non-string tenant selectors instead of coercing them', async () => {
  for (const field of [
    { headers: { 'x-company-id': '' } },
    { query: { companyId: [COMPANY] } },
    { body: { company_id: { toString: () => COMPANY } } },
    { body: { tenantId: null } },
    { body: { companyId: COMPANY, tenant_id: [COMPANY] } },
  ]) {
    const r = await run(guard().handler, fakeReq({ token: issue(), ...field }));
    assert.equal(r.nexted, false);
    assert.deepEqual([r.res.statusCode, r.res.body.error], [403, 'company_mismatch']);
    assert.equal(r.req.serviceAuth, undefined);
  }
});

test('guard: normalizes signed tenant UUID and freezes the verified scope list', async () => {
  const company = 'abcdefab-1234-4abc-8def-abcdefabcdef';
  const token = forge({ ...baseClaims(), cid: company.toUpperCase(), uid: 'user_7' });
  const { handler } = guard({ isMember: async (userId, companyId) => userId === 'user_7' && companyId === company });
  const r = await run(handler, fakeReq({ token, query: { companyId: company.toUpperCase() } }));
  assert.equal(r.nexted, true);
  assert.equal(r.req.serviceAuth.companyId, company);
  assert.ok(Object.isFrozen(r.req.serviceAuth.scopes));
  assert.throws(() => r.req.serviceAuth.scopes.push('bookings.write'), TypeError);
});

test('guard: refused repeated invocation cannot retain earlier authority', async () => {
  const req = fakeReq({ token: issue() });
  const { handler } = guard();
  assert.equal((await run(handler, req)).nexted, true);
  assert.ok(req.serviceAuth);
  const refused = await run(handler, req);
  assert.equal(refused.nexted, false);
  assert.equal(refused.res.statusCode, 401);
  assert.equal(req.serviceAuth, undefined);
});
