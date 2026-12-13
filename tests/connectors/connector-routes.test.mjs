// Connector admin API (#351, #353): guards, company isolation, API key connect, OAuth connect through the signed-in
// callback, test, pause, resume, disconnect and the health view. No network: the OAuth token endpoint is faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import express from 'express';

const manifestMod = await import('../../server/plugins/manifest.ts');
const registryMod = await import('../../server/connectors/registry.ts');
const contract = await import('../../server/connectors/sdk/contract.ts');
const vaultMod = await import('../../server/connectors/vault/credential-vault.ts');
const { createSecretBox, SECRET_KEY_ENV } = await import('../../server/modules/chatbot/secrets/secret-box.ts');
const { createMemoryStateStore } = await import('../../server/connectors/admin/state.ts');
const { createConnectorAdmin } = await import('../../server/connectors/admin/actions.ts');
const { createOAuthFlow, createMemoryPendingStore } = await import('../../server/connectors/vault/oauth-flow.ts');
const { createConnectorAdminRouter, CONNECTORS_PATH } = await import('../../server/connectors/admin/routes.ts');

const FIXTURE = fileURLToPath(new URL('./fixtures/manifests/fake-crm/connector.json', import.meta.url));
const CO1 = '11111111-1111-4111-8111-111111111111';
const CO2 = '22222222-2222-4222-8222-222222222222';
const API_KEY = 'ROUTE-TEST-KEY-VALUE';
const ACCESS = 'ROUTE-TEST-ACCESS-TOKEN';
const REFRESH = 'ROUTE-TEST-REFRESH-TOKEN';
const SECRET = 'ROUTE-TEST-CLIENT-SECRET';
const NOW = Date.parse('2026-12-13T12:00:00Z');

function oauthManifest() {
  return manifestMod.validateConnectorManifest({
    id: 'fake-cal',
    version: '0.1.0',
    vendor: 'Fake Calendar (test)',
    auth: 'oauth2',
    entities: ['booking'],
    requiredScopes: ['calendar.read'],
    webhookEvents: [],
    configSchema: {},
    featureFlag: 'connector_fake_cal',
  });
}

function setup({ oauthOn = true, tokenStatus = 200 } = {}) {
  const crm = manifestMod.validateConnectorManifest(JSON.parse(fs.readFileSync(FIXTURE, 'utf8')));
  const cal = oauthManifest();
  assert.equal(crm.ok, true);
  assert.equal(cal.ok, true);
  const crmDef = {
    id: 'fake-crm', auth: 'api_key', capabilities: ['read'], entities: ['contact'],
    actions: { ping: { kind: 'read', entity: 'contact' } },
    async execute(_req, creds) {
      if (creds.type !== 'api_key' || creds.apiKey !== API_KEY) throw new contract.ConnectorError('auth', 'refused');
      return { ok: true };
    },
  };
  const calDef = {
    id: 'fake-cal', auth: 'oauth2', capabilities: ['read'], entities: ['booking'],
    actions: { list: { kind: 'read', entity: 'booking' } },
    async execute(_req, creds) {
      if (creds.type !== 'oauth2' || creds.accessToken !== ACCESS) throw new contract.ConnectorError('auth', 'refused');
      return { ok: true };
    },
  };
  const settings = registryMod.createMemorySettingsStore();
  const registry = registryMod.createConnectorRegistry({
    discovery: { manifests: [crm.manifest, cal.manifest], rejected: [] },
    implementations: new Map([['fake-crm', crmDef], ['fake-cal', calDef]]),
    isFlagOn: () => true,
    settings,
  });
  const credentials = vaultMod.createMemoryCredentialStore();
  const vault = new vaultMod.CredentialVault(createSecretBox({ env: { [SECRET_KEY_ENV]: randomBytes(32).toString('base64') } }), credentials, () => NOW);
  const state = createMemoryStateStore();
  const posts = [];
  const poster = {
    async postForm(url, form) {
      posts.push({ url, form });
      if (tokenStatus !== 200) return { status: tokenStatus, body: { error: 'invalid_grant' } };
      return { status: 200, body: { access_token: ACCESS, refresh_token: REFRESH, expires_in: 3600, token_type: 'Bearer' } };
    },
  };
  const providers = new Map([['fake-cal', {
    connectorId: 'fake-cal', authorizeUrl: 'https://auth.example.test/authorize', tokenUrl: 'https://auth.example.test/token',
    clientId: 'client-1', clientSecret: SECRET, redirectUri: 'https://app.example.test/app/connectors/callback', scopes: ['calendar.read'],
  }]]);
  const oauth = oauthOn ? createOAuthFlow({ providers, vault, pending: createMemoryPendingStore(), poster, now: () => NOW }) : null;
  const audit = [];
  const admin = createConnectorAdmin({
    registry, vault, state,
    audit: async (r) => { audit.push(r); },
    credentialsFor: async (c, id) => {
      const creds = oauth && id === 'fake-cal' ? await oauth.credentialsFor(c, id) : await vault.load(c, id);
      if (!creds) throw new contract.ConnectorError('auth', 'not connected');
      return creds.type === 'api_key' ? { type: 'api_key', apiKey: creds.apiKey } : { type: 'oauth2', accessToken: creds.accessToken };
    },
    ...(oauth ? { beginOAuth: (c, id) => oauth.beginConnect(c, id), revokeOAuth: (c, id) => oauth.revoke(c, id) } : {}),
    now: () => new Date(NOW),
  });
  const guards = {
    authenticate: (req, res, next) => (req.get('x-test-user') ? next() : res.status(401).json({ error: 'unauthenticated' })),
    requireAdmin: (req, res, next) => (req.get('x-test-role') === 'admin' ? next() : res.status(403).json({ error: 'forbidden' })),
    // Stands in for requireCompanyScope: the company comes from the verified session, here a test header.
    requireCompanyScope: (req, res, next) => {
      const c = req.get('x-test-company');
      if (!c) return res.status(403).json({ error: 'no company' });
      res.locals.companyId = c;
      next();
    },
  };
  const app = express();
  app.use(express.json());
  app.use(createConnectorAdminRouter({
    registry, settings, state, credentials, vault, admin, oauth,
    oauthConfigured: new Set(oauthOn ? ['fake-cal'] : []), now: () => new Date(NOW),
  }, guards));
  return { app, vault, credentials, posts, audit };
}

async function withServer(app, fn) {
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn(async (method, url, { company = CO1, role = 'admin', user = 'u1', body } = {}) => {
      const headers = { 'content-type': 'application/json' };
      if (user) headers['x-test-user'] = user;
      if (role) headers['x-test-role'] = role;
      if (company) headers['x-test-company'] = company;
      const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      return { status: res.status, text, json: text ? JSON.parse(text) : null };
    });
  } finally {
    await new Promise((r) => server.close(r));
  }
}

const row = (res, id) => res.json.connectors.find((c) => c.connectorId === id);

test('every connector route needs sign-in, the admin role and a company', async () => {
  const { app } = setup();
  await withServer(app, async (call) => {
    const routes = [
      ['GET', CONNECTORS_PATH], ['POST', `${CONNECTORS_PATH}/fake-crm/api-key`], ['POST', `${CONNECTORS_PATH}/fake-cal/oauth/start`],
      ['POST', `${CONNECTORS_PATH}/oauth/complete`], ['POST', `${CONNECTORS_PATH}/fake-crm/test`], ['POST', `${CONNECTORS_PATH}/fake-crm/pause`],
      ['POST', `${CONNECTORS_PATH}/fake-crm/resume`], ['DELETE', `${CONNECTORS_PATH}/fake-crm`],
    ];
    for (const [method, url] of routes) {
      assert.equal((await call(method, url, { user: null })).status, 401, `${method} ${url} without sign-in`);
      assert.equal((await call(method, url, { role: 'agent' })).status, 403, `${method} ${url} as non-admin`);
      assert.equal((await call(method, url, { company: null })).status, 403, `${method} ${url} without company`);
    }
  });
});

test('API key connect stores the key sealed, never returns it, and is scoped to the company', async () => {
  const { app, credentials } = setup();
  await withServer(app, async (call) => {
    const before = await call('GET', CONNECTORS_PATH);
    assert.equal(before.status, 200);
    assert.equal(row(before, 'fake-crm').connected, false);
    assert.equal(row(before, 'fake-crm').auth, 'api_key');
    assert.equal(row(before, 'fake-cal').oauthAvailable, true);

    const saved = await call('POST', `${CONNECTORS_PATH}/fake-crm/api-key`, { body: { apiKey: API_KEY, config: { region: 'au' } } });
    assert.equal(saved.status, 200, saved.text);
    assert.deepEqual(saved.json, { connected: true });
    const stored = await credentials.get(CO1, 'fake-crm');
    assert.ok(stored && !stored.sealed.includes(API_KEY), 'key is sealed at rest');

    const after = await call('GET', CONNECTORS_PATH);
    assert.equal(row(after, 'fake-crm').connected, true);
    assert.equal(row(after, 'fake-crm').enabled, true);
    assert.ok(!after.text.includes(API_KEY), 'health view never carries the key');

    const other = await call('GET', CONNECTORS_PATH, { company: CO2 });
    assert.equal(row(other, 'fake-crm').connected, false, 'another company does not see the connection');
    assert.equal((await call('POST', `${CONNECTORS_PATH}/fake-crm/test`, { company: CO2 })).status, 403, 'another company cannot test it');
  });
});

test('bad input is refused with a plain message and no echo', async () => {
  const { app } = setup();
  await withServer(app, async (call) => {
    const empty = await call('POST', `${CONNECTORS_PATH}/fake-crm/api-key`, { body: { apiKey: '   ' } });
    assert.equal(empty.status, 400);
    assert.equal(typeof empty.json.message, 'string');
    assert.equal(typeof empty.json.fix, 'string');
    assert.equal((await call('POST', `${CONNECTORS_PATH}/Bad_ID/api-key`, { body: { apiKey: API_KEY } })).status, 400);
    assert.equal((await call('POST', `${CONNECTORS_PATH}/no-such/api-key`, { body: { apiKey: API_KEY } })).status, 404);
    assert.equal((await call('POST', `${CONNECTORS_PATH}/fake-crm/api-key`, { body: { apiKey: API_KEY, config: [1] } })).status, 400);
    assert.equal((await call('POST', `${CONNECTORS_PATH}/fake-crm/api-key`, { body: { apiKey: API_KEY, config: { region: { x: 1 } } } })).status, 400);
    assert.equal((await call('POST', `${CONNECTORS_PATH}/fake-crm/api-key`, { body: { apiKey: 'k'.repeat(4097) } })).status, 400);
    const wrongKind = await call('POST', `${CONNECTORS_PATH}/fake-cal/api-key`, { body: { apiKey: API_KEY } });
    assert.equal(wrongKind.status, 400, 'an OAuth connector does not take an API key');
    assert.ok(!wrongKind.text.includes(API_KEY));
  });
});

test('test, pause, resume and disconnect work and update the health view', async () => {
  const { app, credentials } = setup();
  await withServer(app, async (call) => {
    await call('POST', `${CONNECTORS_PATH}/fake-crm/api-key`, { body: { apiKey: API_KEY, config: { region: 'au' } } });
    const ok = await call('POST', `${CONNECTORS_PATH}/fake-crm/test`);
    assert.equal(ok.status, 200);
    assert.equal(ok.json.ok, true);
    assert.ok(row(await call('GET', CONNECTORS_PATH), 'fake-crm').lastSuccessAt);

    assert.deepEqual((await call('POST', `${CONNECTORS_PATH}/fake-crm/pause`)).json, { paused: true });
    assert.equal(row(await call('GET', CONNECTORS_PATH), 'fake-crm').paused, true);
    assert.equal((await call('POST', `${CONNECTORS_PATH}/fake-crm/test`)).status, 403, 'a paused connector is not tested');
    assert.deepEqual((await call('POST', `${CONNECTORS_PATH}/fake-crm/resume`)).json, { paused: false });

    const gone = await call('DELETE', `${CONNECTORS_PATH}/fake-crm`);
    assert.deepEqual(gone.json, { connected: false });
    assert.equal(await credentials.get(CO1, 'fake-crm'), null);
    assert.equal(row(await call('GET', CONNECTORS_PATH), 'fake-crm').connected, false);
  });
});

test('a vendor refusing the key is a 200 test result with a fix, never a 401', async () => {
  const { app } = setup();
  await withServer(app, async (call) => {
    await call('POST', `${CONNECTORS_PATH}/fake-crm/api-key`, { body: { apiKey: 'WRONG-KEY', config: { region: 'au' } } });
    const res = await call('POST', `${CONNECTORS_PATH}/fake-crm/test`);
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, false);
    assert.equal(res.json.code, 'auth');
    assert.ok(res.json.guide.fix.length > 0);
    assert.equal(row(await call('GET', CONNECTORS_PATH), 'fake-crm').errorCount, 1);
  });
});

test('OAuth connect: start gives the vendor URL, the signed-in callback completes it once, for that company only', async () => {
  const { app, posts, credentials } = setup();
  await withServer(app, async (call) => {
    const start = await call('POST', `${CONNECTORS_PATH}/fake-cal/oauth/start`);
    assert.equal(start.status, 200, start.text);
    const url = new URL(start.json.url);
    assert.equal(url.origin, 'https://auth.example.test');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.ok(!start.text.includes(SECRET), 'the client secret never leaves the server');
    const state = url.searchParams.get('state');

    const foreign = await call('POST', `${CONNECTORS_PATH}/oauth/complete`, { company: CO2, body: { state, code: 'abc' } });
    assert.equal(foreign.status, 422, 'another company cannot finish this connect');
    assert.equal(posts.length, 0, 'no token exchange for a foreign company');

    const done = await call('POST', `${CONNECTORS_PATH}/oauth/complete`, { body: { state, code: 'abc' } });
    assert.equal(done.status, 200, done.text);
    assert.deepEqual(done.json, { connectorId: 'fake-cal', connected: true });
    assert.equal(posts[0].form.code_verifier.length >= 43, true);
    assert.ok(!done.text.includes(ACCESS) && !done.text.includes(REFRESH));
    const stored = await credentials.get(CO1, 'fake-cal');
    assert.ok(stored && !stored.sealed.includes(ACCESS));

    const health = row(await call('GET', CONNECTORS_PATH), 'fake-cal');
    assert.equal(health.connected, true);
    assert.equal(health.enabled, true);
    assert.equal(health.tokenExpiresAt, new Date(NOW + 3600_000).toISOString(), 'token expiry shows in the health view');

    assert.equal((await call('POST', `${CONNECTORS_PATH}/fake-cal/test`)).json.ok, true);
    const again = await call('POST', `${CONNECTORS_PATH}/oauth/complete`, { body: { state, code: 'abc' } });
    assert.equal(again.status, 422, 'a state works once');
  });
});

test('OAuth: a refused token exchange is a 422 with a fix, and missing state or OAuth setup is refused', async () => {
  const refused = setup({ tokenStatus: 400 });
  await withServer(refused.app, async (call) => {
    const start = await call('POST', `${CONNECTORS_PATH}/fake-cal/oauth/start`);
    const state = new URL(start.json.url).searchParams.get('state');
    const res = await call('POST', `${CONNECTORS_PATH}/oauth/complete`, { body: { state, code: 'abc' } });
    assert.equal(res.status, 422);
    assert.equal(res.json.error, 'auth');
    assert.ok(res.json.fix.length > 0);
    assert.equal((await call('POST', `${CONNECTORS_PATH}/oauth/complete`, { body: { code: 'abc' } })).status, 400);
    assert.equal((await call('POST', `${CONNECTORS_PATH}/oauth/complete`, { body: { state: 'x'.repeat(40) } })).status, 400);
  });
  const off = setup({ oauthOn: false });
  await withServer(off.app, async (call) => {
    assert.equal(row(await call('GET', CONNECTORS_PATH), 'fake-cal').oauthAvailable, false);
    assert.equal((await call('POST', `${CONNECTORS_PATH}/fake-cal/oauth/start`)).status, 400);
    assert.equal((await call('POST', `${CONNECTORS_PATH}/oauth/complete`, { body: { state: 'x'.repeat(40), code: 'abc' } })).status, 400);
  });
});
