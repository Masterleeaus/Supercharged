// Connector production wiring (#351): off by default, OAuth endpoints and app credentials from the environment,
// Jobber left out without its API version, and the form poster used for token calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const { buildConnectorRouteDeps, connectorsEnabled, createHttpFormPoster, createConnectorAuditSink } = await import('../../server/connectors/wiring.ts');
const { oauthProvidersFromEnv, OAUTH_ENDPOINTS, connectorEnvPrefix, CONNECTOR_OAUTH_CALLBACK_PATH } = await import('../../server/connectors/oauth-providers.ts');
const { SECRET_KEY_ENV } = await import('../../server/modules/chatbot/secrets/secret-box.ts');

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const fakePool = { connect: async () => { throw new Error('no database in this test'); } };
const noHttp = async () => { throw new Error('no network in this test'); };
const noAudit = async () => {};

test('connectors are off unless CONNECTORS_ENABLED is on', () => {
  assert.equal(connectorsEnabled({}), false);
  assert.equal(connectorsEnabled({ CONNECTORS_ENABLED: 'true' }), true);
  assert.equal(buildConnectorRouteDeps({ pool: fakePool, repoRoot: REPO, http: noHttp, fetch: noHttp, audit: noAudit, env: {} }), null);
  assert.equal(buildConnectorRouteDeps({ pool: null, repoRoot: REPO, http: noHttp, fetch: noHttp, audit: noAudit, env: { CONNECTORS_ENABLED: 'true' } }), null);
});

test('with the flag on, each connector still needs its own flag, and OAuth needs https APP_URL plus app credentials', () => {
  const env = {
    CONNECTORS_ENABLED: 'true',
    [SECRET_KEY_ENV]: randomBytes(32).toString('base64'),
    CONNECTOR_GOOGLE_CALENDAR: 'true',
    CONNECTOR_JOBBER: 'true',
    CONNECTOR_GOOGLE_CALENDAR_CLIENT_ID: 'gid',
    CONNECTOR_GOOGLE_CALENDAR_CLIENT_SECRET: 'gsecret',
    APP_URL: 'https://app.superchargedat.work',
  };
  const deps = buildConnectorRouteDeps({ pool: fakePool, repoRoot: REPO, http: noHttp, fetch: noHttp, audit: noAudit, env });
  assert.ok(deps);
  const ids = deps.registry.registered().map((r) => r.manifest.id);
  assert.ok(ids.includes('google-calendar'));
  assert.ok(!ids.includes('jobber'), 'Jobber is left out without JOBBER_API_VERSION');
  assert.ok(!ids.includes('outlook-calendar'), 'a connector without its own flag is not registered');
  assert.deepEqual([...deps.oauthConfigured], ['google-calendar']);

  const withVersion = buildConnectorRouteDeps({ pool: fakePool, repoRoot: REPO, http: noHttp, fetch: noHttp, audit: noAudit, env: { ...env, JOBBER_API_VERSION: '2025-01-01' } });
  assert.ok(withVersion.registry.registered().some((r) => r.manifest.id === 'jobber'));

  const httpApp = buildConnectorRouteDeps({ pool: fakePool, repoRoot: REPO, http: noHttp, fetch: noHttp, audit: noAudit, env: { ...env, APP_URL: 'http://localhost:5000' } });
  assert.equal(httpApp.oauth, null, 'no OAuth without an https app address');
});

test('OAuth providers: vendor endpoints, callback path, scopes and Google offline access', () => {
  const connectors = [
    { id: 'google-calendar', auth: 'oauth2', requiredScopes: ['https://www.googleapis.com/auth/calendar.events'] },
    { id: 'jobber', auth: 'oauth2', requiredScopes: ['read_jobs'] },
    { id: 'twilio', auth: 'api_key', requiredScopes: [] },
  ];
  const env = {
    CONNECTOR_GOOGLE_CALENDAR_CLIENT_ID: 'gid', CONNECTOR_GOOGLE_CALENDAR_CLIENT_SECRET: 'gs',
    CONNECTOR_JOBBER_CLIENT_ID: 'jid', CONNECTOR_JOBBER_CLIENT_SECRET: 'js',
    CONNECTOR_TWILIO_CLIENT_ID: 'x', CONNECTOR_TWILIO_CLIENT_SECRET: 'y',
  };
  const providers = oauthProvidersFromEnv(connectors, env, 'https://app.superchargedat.work/');
  assert.deepEqual([...providers.keys()].sort(), ['google-calendar', 'jobber']);
  const g = providers.get('google-calendar');
  assert.equal(g.redirectUri, `https://app.superchargedat.work${CONNECTOR_OAUTH_CALLBACK_PATH}`);
  assert.equal(g.tokenUrl, OAUTH_ENDPOINTS['google-calendar'].tokenUrl);
  assert.deepEqual(g.authorizeParams, { access_type: 'offline', prompt: 'consent' });
  assert.deepEqual(g.scopes, connectors[0].requiredScopes);
  assert.deepEqual(providers.get('jobber').scopes, [], 'Jobber scopes are set on the app');
  assert.equal(oauthProvidersFromEnv(connectors, env, 'http://app.example').size, 0);
  assert.equal(oauthProvidersFromEnv(connectors, env, undefined).size, 0);
  assert.equal(oauthProvidersFromEnv(connectors, { CONNECTOR_JOBBER_CLIENT_ID: 'jid' }, 'https://a.example').size, 0, 'both id and secret are needed');
  assert.equal(connectorEnvPrefix('outlook-calendar'), 'CONNECTOR_OUTLOOK_CALENDAR');
  for (const endpoints of Object.values(OAUTH_ENDPOINTS)) {
    assert.equal(new URL(endpoints.authorizeUrl).protocol, 'https:');
    assert.equal(new URL(endpoints.tokenUrl).protocol, 'https:');
  }
});

test('the form poster sends a urlencoded body without following redirects and parses JSON', async () => {
  const calls = [];
  const poster = createHttpFormPoster(async (req) => {
    calls.push(req);
    return { status: 200, headers: {}, body: '{"access_token":"t"}' };
  });
  const res = await poster.postForm('https://auth.example/token', { grant_type: 'authorization_code', code: 'a b&c' });
  assert.deepEqual(res, { status: 200, body: { access_token: 't' } });
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].redirect, 'manual');
  assert.ok(calls[0].timeoutMs > 0);
  assert.equal(calls[0].headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(calls[0].body, 'grant_type=authorization_code&code=a+b%26c');
  const notJson = createHttpFormPoster(async () => ({ status: 502, headers: {}, body: '<html>' }));
  assert.deepEqual(await notJson.postForm('https://auth.example/token', {}), { status: 502, body: null });
});

test('the audit sink writes the outcome and leaves the payload out', async () => {
  const rows = [];
  const sink = createConnectorAuditSink(async (e) => { rows.push(e); });
  await sink({ companyId: 'c1', connector: 'jobber', action: 'list', idempotencyKey: null, outcome: 'failure', errorCode: 'auth', attempts: 1, durationMs: 5, payload: { secret: 'x' }, at: 'now' });
  assert.equal(rows[0].action, 'connector.action');
  assert.equal(rows[0].resourceId, 'jobber');
  assert.equal(rows[0].metadata.errorCode, 'auth');
  assert.ok(!JSON.stringify(rows[0]).includes('secret'));
});
