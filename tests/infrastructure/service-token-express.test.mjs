/**
 * Internal service-token guard (#194) inside a real Express app, over HTTP.
 *
 * No production route mounts this guard yet: the caller inventory in docs/INTERNAL_SERVICE_TOKENS.md found no
 * internal HTTP service caller in the MVP (one process; background jobs run in-process; the Front Desk plugin
 * uses its own site HMAC, #477). This test proves the guard behaves the same under Express's real header,
 * query and JSON body parsing as in the unit tests, so the first real caller can mount it as is.
 * Config comes from loadServiceTokenConfig with test-only keys. No database or network beyond 127.0.0.1.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  issueServiceToken,
  parseServiceKeyRing,
  createMemoryReplayStore,
} from '../../server/infrastructure/service-auth/service-token.ts';
import { requireServiceToken, loadServiceTokenConfig, SERVICE_TOKEN_HEADER } from '../../server/infrastructure/service-auth/require-service-token.ts';

const KEY_OLD = 'a1'.repeat(32);
const KEY_NEW = 'b2'.repeat(32);
const COMPANY = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const AUDIENCE = 'supercharged-api';
const POLICY = Object.freeze({
  'booking-worker': { 'supercharged-api': ['bookings.read'], 'front-desk-service': ['frontdesk.sync'] },
});
let seq = 0;
const tokenId = () => `express-token-${String(++seq).padStart(16, '0')}`;
const nowS = () => Math.floor(Date.now() / 1000);

function issue({ keys = `k2=${KEY_NEW}`, audience = AUDIENCE, scopes = ['bookings.read'], companyId = COMPANY, userId, now = nowS() } = {}) {
  return issueServiceToken({
    ring: parseServiceKeyRing(keys), policy: POLICY, issuer: 'booking-worker', audience, scopes, companyId,
    ...(userId ? { userId } : {}), nowSeconds: now, tokenId,
  });
}

/** env is what the process would read; members is who belongs to which company right now. */
async function mount({ env = { SERVICE_TOKEN_KEYS: `k2=${KEY_NEW},k1=${KEY_OLD}` }, members = new Set([`user_7:${COMPANY}`]) } = {}) {
  const receipts = [];
  const guard = requireServiceToken({
    config: loadServiceTokenConfig(env),
    policy: POLICY,
    audience: AUDIENCE,
    scope: 'bookings.read',
    replay: createMemoryReplayStore({ nowSeconds: nowS }),
    nowSeconds: nowS,
    isMember: async (userId, companyId) => members.has(`${userId}:${companyId}`),
    receipt: (r) => receipts.push(r),
  });
  const app = express();
  app.use(express.json());
  const handled = [];
  app.post('/internal/bookings/:id', guard, (req, res) => {
    handled.push(req.serviceAuth);
    res.json({ companyId: req.serviceAuth.companyId, userId: req.serviceAuth.userId ?? null });
  });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (token, { query = '', headers = {}, body = {} } = {}) => {
    const res = await fetch(`${base}/internal/bookings/b1${query}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { [SERVICE_TOKEN_HEADER]: token } : {}), ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };
  return { call, receipts, handled, close: () => new Promise((r) => server.close(r)) };
}

test('a valid token reaches the handler with the company from the token', async () => {
  const m = await mount();
  try {
    const r = await m.call(issue({ userId: 'user_7' }));
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { companyId: COMPANY, userId: 'user_7' });
    assert.equal(m.receipts.at(-1).outcome, 'allowed');
  } finally { await m.close(); }
});

test('wrong audience: a token for another service gets the same 401 and never reaches the handler', async () => {
  const m = await mount();
  try {
    const r = await m.call(issue({ audience: 'front-desk-service', scopes: ['frontdesk.sync'] }));
    assert.equal(r.status, 401);
    assert.deepEqual(r.json, { error: 'service_token_invalid' });
    assert.equal(m.receipts.at(-1).reason, 'wrong_audience');
    assert.equal(m.handled.length, 0);
  } finally { await m.close(); }
});

test('replay: the same token works once', async () => {
  const m = await mount();
  try {
    const token = issue();
    assert.equal((await m.call(token)).status, 200);
    const again = await m.call(token);
    assert.equal(again.status, 401);
    assert.equal(m.receipts.at(-1).reason, 'replayed');
    assert.equal(m.handled.length, 1);
  } finally { await m.close(); }
});

test('expired tokens are refused', async () => {
  const m = await mount();
  try {
    const r = await m.call(issue({ now: nowS() - 600 }));
    assert.equal(r.status, 401);
    assert.equal(m.receipts.at(-1).reason, 'expired');
  } finally { await m.close(); }
});

test('rotation and revocation: an old key verifies while in the ring, and is refused once revoked or removed', async () => {
  const oldKeyToken = () => issue({ keys: `k1=${KEY_OLD}` });
  const rotating = await mount();
  try {
    assert.equal((await rotating.call(oldKeyToken())).status, 200, 'old key still in the ring');
  } finally { await rotating.close(); }

  const revoked = await mount({ env: { SERVICE_TOKEN_KEYS: `k2=${KEY_NEW},k1=${KEY_OLD}`, SERVICE_TOKEN_REVOKED_KIDS: 'k1' } });
  try {
    const r = await revoked.call(oldKeyToken());
    assert.equal(r.status, 401);
    assert.equal(revoked.receipts.at(-1).reason, 'revoked_key');
    assert.equal((await revoked.call(issue())).status, 200, 'the new key keeps working');
  } finally { await revoked.close(); }

  const removed = await mount({ env: { SERVICE_TOKEN_KEYS: `k2=${KEY_NEW}` } });
  try {
    assert.equal((await removed.call(oldKeyToken())).status, 401);
    assert.equal(removed.receipts.at(-1).reason, 'unknown_key');
  } finally { await removed.close(); }
});

test('a revoked membership is refused even with a valid token', async () => {
  const m = await mount({ members: new Set() });
  try {
    const r = await m.call(issue({ userId: 'user_7' }));
    assert.equal(r.status, 403);
    assert.deepEqual(r.json, { error: 'not_a_member' });
    assert.equal(m.handled.length, 0);
  } finally { await m.close(); }
});

test('another company named in a header, the query or the body is refused', async () => {
  const m = await mount();
  try {
    for (const where of [
      { headers: { 'X-Company-Id': OTHER } },
      { headers: { 'X-Tenant-Id': OTHER } },
      { query: `?companyId=${OTHER}` },
      { body: { company_id: OTHER } },
      { body: { tenantId: [COMPANY] } },
    ]) {
      const r = await m.call(issue(), where);
      assert.equal(r.status, 403, JSON.stringify(where));
      assert.deepEqual(r.json, { error: 'company_mismatch' });
    }
    // The same company in upper case is the same company.
    assert.equal((await m.call(issue(), { headers: { 'X-Company-Id': COMPANY.toUpperCase() } })).status, 200);
    assert.equal(m.handled.length, 1);
  } finally { await m.close(); }
});

test('missing configuration: no keys answers 503, and a missing token 401', async () => {
  const off = await mount({ env: {} });
  try {
    const r = await off.call(issue());
    assert.equal(r.status, 503);
    assert.deepEqual(r.json, { error: 'service_auth_disabled' });
  } finally { await off.close(); }
  const on = await mount();
  try {
    assert.equal((await on.call(null)).status, 401);
    assert.equal(on.receipts.at(-1).reason, 'missing');
  } finally { await on.close(); }
  assert.throws(() => loadServiceTokenConfig({ SERVICE_TOKEN_KEYS: `k2=${KEY_NEW}`, SERVICE_TOKEN_REVOKED_KIDS: 'k2' }), /active_key_revoked/);
});

test('receipts never hold the token or a key', async () => {
  const m = await mount();
  try {
    const token = issue();
    await m.call(token);
    await m.call(token);
    const text = JSON.stringify(m.receipts);
    assert.ok(!text.includes(token.split('.')[2]));
    assert.ok(!text.includes(KEY_NEW) && !text.includes(KEY_OLD));
  } finally { await m.close(); }
});
