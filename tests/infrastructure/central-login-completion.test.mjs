// Central login completion: access check, link mode, company lookup without a claim, failure codes
// and logout. Test fixtures only; nothing here is a real credential.
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, sign as cryptoSign} from 'node:crypto';
import {loadCentralSsoConfig} from '../../server/infrastructure/central-sso/config.ts';
import {createCentralOidcFlow, createMemoryPendingStore, centralLogoutRedirect, CENTRAL_SCOPES} from '../../server/infrastructure/central-sso/oidc-flow.ts';
import {createCentralSignIn, createAccessApprovals} from '../../server/infrastructure/central-sso/sign-in.ts';
import {createCentralAccessCheck, accessCheckUrl} from '../../server/infrastructure/central-sso/access-check.ts';
import {createCentralSsoHandlers, publicFailureCode} from '../../server/infrastructure/central-sso/http-handlers.ts';

const ISSUER = 'https://central.example';
const COMPANY = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const META = {
 issuer: ISSUER,
 authorizationEndpoint: 'https://central.example/oidc/auth',
 tokenEndpoint: 'https://central.example/oidc/token',
 jwksUri: 'https://central.example/oidc/jwks',
 endSessionEndpoint: 'https://central.example/oidc/session/end',
};
const base = {
 enabled: true, issuer: ISSUER, clientId: 'desk-client-test', clientSecret: 'test-only-secret',
 redirectUri: 'https://desk.example/auth/titan/desk/callback', audience: 'https://api.desk.example',
 apiBaseUrl: 'https://central-api.example', postLogoutRedirectUri: 'https://desk.example/',
};
const rsa = generateKeyPairSync('rsa', {modulusLength: 2048});
const jwk = {...rsa.publicKey.export({format: 'jwk'}), kid: 'k1', alg: 'RS256', use: 'sig'};
const b64u = (x) => Buffer.from(x).toString('base64url');
function idToken(nonce, extra = {}) {
 const now = Math.floor(Date.now() / 1000);
 const h = b64u(JSON.stringify({alg: 'RS256', kid: 'k1', typ: 'JWT'}));
 const p = b64u(JSON.stringify({iss: ISSUER, aud: base.clientId, sub: 'logto-user-1', iat: now, exp: now + 300, nonce, ...extra}));
 return `${h}.${p}.${cryptoSign('sha256', Buffer.from(`${h}.${p}`), rsa.privateKey).toString('base64url')}`;
}

function setup({config = base, findLinkedCompanies, accessToken = 'user-access-token', claims = {}} = {}) {
 const ctx = {tokenBodies: [], nonce: null};
 const fetchImpl = async (url, init) => {
  assert.equal(url, META.tokenEndpoint);
  ctx.tokenBodies.push(init.body);
  const body = {id_token: idToken(ctx.nonce, claims)};
  if (accessToken !== null) body.access_token = accessToken;
  return new Response(JSON.stringify(body), {status: 200, headers: {'content-type': 'application/json'}});
 };
 const flow = createCentralOidcFlow({
  config, discovery: async () => META, jwksKeys: async (kid) => (kid === 'k1' ? jwk : null),
  pending: createMemoryPendingStore(), fetchImpl, findLinkedCompanies,
 });
 async function login(options) {
  const s = await flow.start(options);
  assert.equal(s.ok, true);
  const url = new URL(s.redirectUrl);
  ctx.nonce = url.searchParams.get('nonce');
  return {state: s.state, url, input: {query: {code: 'code-1', state: s.state}, cookieState: s.state}};
 }
 return {flow, ctx, login};
}

// ---- config ----

const env = {
 CENTRAL_SSO_ENABLED: 'true', CENTRAL_OIDC_ISSUER: ISSUER, CENTRAL_OIDC_CLIENT_ID: 'c', CENTRAL_OIDC_CLIENT_SECRET: 's',
 CENTRAL_OIDC_REDIRECT_URI: base.redirectUri, TITAN_DESK_AUDIENCE: 'https://api.desk.example',
 CENTRAL_API_BASE_URL: 'https://central-api.example',
};

test('company claim is optional and post-logout goes back to the app origin', () => {
 const c = loadCentralSsoConfig(env);
 assert.equal(c.enabled, true);
 assert.equal(c.companyClaim, undefined);
 assert.equal(c.postLogoutRedirectUri, 'https://desk.example/');
 assert.equal(c.apiBaseUrl, 'https://central-api.example');
});

test('the sign-in resource falls back to TITAN_DESK_AUDIENCE when no resource is set', () => {
 assert.equal(loadCentralSsoConfig(env).resource, 'https://api.desk.example');
});

test("Central's supercharged.env works as written: resource from TITAN_OIDC_RESOURCE, audience = client id", () => {
 const c = loadCentralSsoConfig({...env, TITAN_DESK_AUDIENCE: 'c', TITAN_OIDC_RESOURCE: 'urn:titan-central:app:supercharged'});
 assert.equal(c.resource, 'urn:titan-central:app:supercharged');
 assert.equal(c.audience, 'c');
});

test('CENTRAL_OIDC_RESOURCE wins over TITAN_OIDC_RESOURCE', () => {
 const c = loadCentralSsoConfig({...env, TITAN_OIDC_RESOURCE: 'urn:a', CENTRAL_OIDC_RESOURCE: 'urn:b'});
 assert.equal(c.resource, 'urn:b');
});

test('a resource equal to the client id is refused with a clear message', () => {
 assert.throws(() => loadCentralSsoConfig({...env, TITAN_DESK_AUDIENCE: 'c'}), /TITAN_OIDC_RESOURCE/);
});

test('start sends the configured resource, not the audience, when both are set', async () => {
 const {login} = setup({config: {...base, resource: 'urn:titan-central:app:supercharged'}});
 const {url} = await login();
 assert.equal(url.searchParams.get('resource'), 'urn:titan-central:app:supercharged');
});

// ---- start ----

test('start asks for openid profile email and the Supercharged API resource', async () => {
 const {login} = setup();
 const {url} = await login();
 assert.equal(url.searchParams.get('scope'), CENTRAL_SCOPES);
 assert.equal(url.searchParams.get('resource'), base.audience);
});

test('token request carries the resource, and a missing access token fails', async () => {
 let {login, flow, ctx} = setup({findLinkedCompanies: async () => [COMPANY]});
 let l = await login();
 assert.equal((await flow.complete(l.input)).ok, true);
 assert.equal(ctx.tokenBodies[0].get('resource'), base.audience);
 ({login, flow} = setup({findLinkedCompanies: async () => [COMPANY], accessToken: null}));
 l = await login();
 assert.deepEqual(await flow.complete(l.input), {ok: false, reason: 'token_exchange'});
});

// ---- company without a claim ----

test('without a company claim the single verified link picks the company', async () => {
 const calls = [];
 const {login, flow} = setup({findLinkedCompanies: async (...a) => { calls.push(a); return [COMPANY]; }});
 const r = await flow.complete((await login()).input);
 assert.equal(r.ok, true);
 assert.equal(r.selection.companyId, COMPANY);
 assert.equal(r.accessToken, 'user-access-token');
 assert.deepEqual(calls, [[ISSUER, 'logto-user-1']]);
});

test('no link, several links, or no lookup fail closed', async () => {
 let s = setup({findLinkedCompanies: async () => []});
 assert.deepEqual(await s.flow.complete((await s.login()).input), {ok: false, reason: 'no_local_account'});
 s = setup({findLinkedCompanies: async () => [COMPANY, OTHER]});
 assert.deepEqual(await s.flow.complete((await s.login()).input), {ok: false, reason: 'company_selection_required'});
 s = setup({findLinkedCompanies: async () => { throw new Error('db down'); }});
 assert.deepEqual(await s.flow.complete((await s.login()).input), {ok: false, reason: 'no_local_account'});
 s = setup();
 assert.deepEqual(await s.flow.complete((await s.login()).input), {ok: false, reason: 'company_claim'});
});

test('a configured claim that disagrees with the link intent is refused', async () => {
 const s = setup({config: {...base, companyClaim: 'company_id'}, claims: {company_id: OTHER}});
 const l = await s.login({link: {userId: 'u1', companyId: COMPANY}});
 assert.deepEqual(await s.flow.complete(l.input), {ok: false, reason: 'company_mismatch'});
});

// ---- sign-in ----

function signInFor(s, {checkAccess, createLink, resolve} = {}) {
 const approvals = createAccessApprovals();
 const issued = [];
 const signIn = createCentralSignIn({
  complete: (i) => s.flow.complete(i),
  resolve: resolve ?? (async (sel) => (approvals.has(sel) ? {userId: 'local-1', companyId: COMPANY, role: 'admin', revision: 1} : null)),
  issueNativeToken: async (...a) => { issued.push(a); return 't'.repeat(64); },
  checkAccess, approvals, createLink,
 });
 return {signIn, issued, approvals};
}

test('sign-in needs Central to allow the session; a denial issues nothing', async () => {
 const s = setup({findLinkedCompanies: async () => [COMPANY]});
 const seen = [];
 let {signIn, issued} = signInFor(s, {checkAccess: async (...a) => { seen.push(a); return {allowed: false, reason: 'link_missing'}; }});
 assert.deepEqual(await signIn((await s.login()).input), {ok: false, reason: 'central_access_denied', detail: 'link_missing'});
 assert.deepEqual(seen, [[COMPANY, 'user-access-token']]);
 assert.equal(issued.length, 0);

 ({signIn, issued} = signInFor(s));
 assert.deepEqual(await signIn((await s.login()).input), {ok: false, reason: 'central_access_denied', detail: 'not_configured'});
 assert.equal(issued.length, 0);

 ({signIn, issued} = signInFor(s, {checkAccess: async () => { throw new Error('boom'); }}));
 assert.deepEqual(await signIn((await s.login()).input), {ok: false, reason: 'central_access_denied', detail: 'central_unavailable'});
});

test('sign-in succeeds only after Central allowed it, and the resolver sees that approval', async () => {
 const s = setup({findLinkedCompanies: async () => [COMPANY]});
 const {signIn, issued} = signInFor(s, {checkAccess: async () => ({allowed: true, role: 'member'})});
 const r = await signIn((await s.login()).input);
 assert.equal(r.ok, true);
 assert.equal(r.mode, 'signed_in');
 assert.deepEqual(issued, [['local-1', 'admin', COMPANY]]);
});

test('link mode links the signed-in user and issues no session', async () => {
 const s = setup({findLinkedCompanies: async () => []});
 const links = [];
 const {signIn, issued} = signInFor(s, {
  checkAccess: async () => assert.fail('no access check in link mode'),
  createLink: async (x) => { links.push(x); return true; },
 });
 const r = await signIn((await s.login({link: {userId: 'u1', companyId: COMPANY}})).input);
 assert.deepEqual(r, {ok: true, mode: 'linked', link: {userId: 'u1', companyId: COMPANY}});
 assert.deepEqual(links, [{issuer: ISSUER, subject: 'logto-user-1', companyId: COMPANY, userId: 'u1'}]);
 assert.equal(issued.length, 0);
});

test('link mode fails closed when the link is refused', async () => {
 const s = setup();
 let {signIn} = signInFor(s, {createLink: async () => false});
 assert.deepEqual(await signIn((await s.login({link: {userId: 'u1', companyId: COMPANY}})).input), {ok: false, reason: 'link_refused'});
 ({signIn} = signInFor(s, {createLink: async () => { throw new Error('x'); }}));
 assert.deepEqual(await signIn((await s.login({link: {userId: 'u1', companyId: COMPANY}})).input), {ok: false, reason: 'link_refused'});
});

// ---- Central access check client ----

test('access check calls Central with the user token and maps answers', async () => {
 const calls = [];
 const answers = [
  [200, {allowed: true, role: 'owner'}],
  [403, {allowed: false, reason: 'link_missing'}],
  [403, {allowed: false, reason: 'Not A Code <script>'}],
  [401, {}],
  [503, {}],
  [200, {allowed: false}],
 ];
 const check = createCentralAccessCheck({apiBaseUrl: 'https://central-api.example', fetchImpl: async (url, init) => {
  calls.push({url, init});
  const [status, body] = answers.shift();
  return new Response(JSON.stringify(body), {status});
 }});
 assert.deepEqual(await check(COMPANY, 'tok'), {allowed: true, role: 'owner'});
 assert.deepEqual(await check(COMPANY, 'tok'), {allowed: false, reason: 'link_missing'});
 assert.deepEqual(await check(COMPANY, 'tok'), {allowed: false, reason: 'denied'});
 assert.deepEqual(await check(COMPANY, 'tok'), {allowed: false, reason: 'unauthenticated'});
 assert.deepEqual(await check(COMPANY, 'tok'), {allowed: false, reason: 'central_unavailable'});
 assert.deepEqual(await check(COMPANY, 'tok'), {allowed: false, reason: 'central_unavailable'});
 const u = new URL(calls[0].url);
 assert.equal(u.origin + u.pathname, 'https://central-api.example/v1/access/check');
 assert.equal(u.searchParams.get('organisation_id'), COMPANY);
 assert.equal(u.searchParams.get('application'), 'desk');
 assert.equal(u.searchParams.get('action'), 'session:open');
 assert.equal(calls[0].init.headers.authorization ?? calls[0].init.headers.Authorization, 'Bearer tok');
 assert.equal(calls[0].init.redirect, 'error');
});

test('access check refuses bad input and network errors without calling out', async () => {
 let called = 0;
 const check = createCentralAccessCheck({apiBaseUrl: 'https://central-api.example', fetchImpl: async () => { called++; throw new Error('net'); }});
 assert.deepEqual(await check('not-a-uuid', 'tok'), {allowed: false, reason: 'bad_request'});
 assert.deepEqual(await check(COMPANY, ''), {allowed: false, reason: 'bad_request'});
 assert.equal(called, 0);
 assert.deepEqual(await check(COMPANY, 'tok'), {allowed: false, reason: 'central_unavailable'});
 assert.match(accessCheckUrl('https://central-api.example/', COMPANY), /^https:\/\/central-api\.example\/v1\/access\/check\?/);
});

// ---- HTTP handlers ----

function fakeRes() {
 const r = {statusCode: 200, headers: {}, body: undefined, redirectTo: null};
 r.status = (c) => { r.statusCode = c; return r; };
 r.json = (b) => { r.body = b; return r; };
 r.setHeader = (n, v) => { r.headers[n] = v; return r; };
 r.redirect = (c, u) => { r.statusCode = c; r.redirectTo = u; return r; };
 return r;
}

test('public failure codes never echo internal reasons', () => {
 assert.equal(publicFailureCode('no_local_account'), 'not_linked');
 assert.equal(publicFailureCode('central_access_denied'), 'access_denied');
 assert.equal(publicFailureCode('company_selection_required'), 'choose_company');
 assert.equal(publicFailureCode('unknown_state'), 'expired');
 assert.equal(publicFailureCode('provider_error'), 'cancelled');
 assert.equal(publicFailureCode('bad_signature'), 'failed');
});

test('callback redirects failures to the login page and links to the app', async () => {
 const handlers = createCentralSsoHandlers({
  flow: {start: async () => ({ok: true, state: 's1', redirectUrl: 'https://central.example/oidc/auth?x=1'})},
  signIn: async ({query}) => (query.mode === 'link'
   ? {ok: true, mode: 'linked', link: {userId: 'u', companyId: COMPANY}}
   : {ok: false, reason: 'central_access_denied', detail: 'link_missing'}),
  establishSession: async () => true,
  landingPath: '/login?central=done', failurePath: '/login', linkedPath: '/app?central_linked=1',
 });
 let res = fakeRes();
 await handlers.callback({query: {}, headers: {}}, res);
 assert.equal(res.redirectTo, '/login?central_error=access_denied');
 res = fakeRes();
 await handlers.callback({query: {mode: 'link'}, headers: {}}, res);
 assert.equal(res.redirectTo, '/app?central_linked=1');
 res = fakeRes();
 await handlers.startLink({userId: 'u', companyId: COMPANY}, res);
 assert.equal(res.statusCode, 200);
 assert.deepEqual(res.body, {url: 'https://central.example/oidc/auth?x=1'});
 assert.match(String(res.headers['Set-Cookie']), /^__Host-central_sso_txn=s1;/);
});

// ---- logout ----

test('logout goes to Logto end-session with client id and post-logout redirect', () => {
 const u = new URL(centralLogoutRedirect(base, META));
 assert.equal(u.origin + u.pathname, META.endSessionEndpoint);
 assert.equal(u.searchParams.get('client_id'), base.clientId);
 assert.equal(u.searchParams.get('post_logout_redirect_uri'), 'https://desk.example/');
 assert.equal(centralLogoutRedirect({...base, globalLogoutUrl: 'https://central.example/logout'}, META), 'https://central.example/logout');
 assert.equal(centralLogoutRedirect(base, {...META, endSessionEndpoint: undefined}), null);
 assert.equal(centralLogoutRedirect({enabled: false}, META), null);
});
