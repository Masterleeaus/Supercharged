/** Central OIDC sign-in: authorization code flow with PKCE (S256), state and nonce.
 * Produces a VerifiedDeskCentralSelection only after the real callback has
 * exchanged the code and verified the ID token. Browser input is never trusted
 * as authority. Disabled unless the config has enabled:true.
 *
 * Logto conventions (Central's identity provider):
 * - The ID token audience is the OIDC client id.
 * - The authorization and token requests carry resource (TITAN_OIDC_RESOURCE, else TITAN_DESK_AUDIENCE), so the access token is
 *   a JWT for Supercharged's API resource. That token is used once, server side, for Central's access
 *   check (GET /v1/access/check) and is never stored or sent to the browser.
 * - The company comes from a configured verified claim, or else from the account being connected
 *   (link mode), or else from the user's single verified Supercharged link.
 */
import type {CentralSsoConfig} from './config.ts';
import type {FetchLike, OidcMetadata, Jwk} from './discovery.ts';
import {verifyIdToken, type IdTokenFailure} from './id-token.ts';
import {createPkce, randomToken, safeEqual, type RandomBytes} from './pkce.ts';
import {isCompanyId} from '../database/tenant-context.ts';
import type {VerifiedDeskCentralSelection} from './selection-contract.ts';

export const TXN_COOKIE = '__Host-central_sso_txn';
const PENDING_TTL_MS = 10 * 60 * 1000;
const MAX_PARAM = 2048;

/** Link mode: a signed-in Supercharged user connecting their Central identity. Set by the server only. */
export type LinkIntent = {userId: string; companyId: string};
export type PendingLogin = {codeVerifier: string; nonce: string; link?: LinkIntent | null};
export const CENTRAL_SCOPES = 'openid profile email';

export interface PendingStore {
 /** Returns false when the record could not be stored (store full). The caller must not redirect then. */
 put(state: string, record: PendingLogin, ttlMs: number): boolean | Promise<boolean>;
 /** Single use: returns the record once, then nothing for that state. */
 take(state: string): PendingLogin | null | Promise<PendingLogin | null>;
}

/** In-memory store. Single process only. Multi-instance deploys use createDatabasePendingStore (pending-store-db.ts). */
export function createMemoryPendingStore({clock = Date.now, maxEntries = 1000}: {clock?: () => number; maxEntries?: number} = {}): PendingStore {
 const map = new Map<string, {record: PendingLogin; expiresAt: number}>();
 return {
  put(state, record, ttlMs) {
   const now = clock();
   for (const [k, v] of map) if (v.expiresAt <= now) map.delete(k);
   if (map.size >= maxEntries) return false;
   map.set(state, {record, expiresAt: now + ttlMs});
   return true;
  },
  take(state) {
   const entry = map.get(state);
   map.delete(state);
   if (!entry || entry.expiresAt <= clock()) return null;
   return entry.record;
  },
 };
}

export type FlowFailure =
 | 'disabled' | 'provider_error' | 'bad_request' | 'state_mismatch' | 'unknown_state'
 | 'metadata' | 'token_exchange' | 'id_token' | 'company_claim' | 'session_unavailable'
 | 'company_mismatch' | 'company_selection_required' | 'no_local_account';

export type FlowStart = {ok: true; redirectUrl: string; state: string} | {ok: false; reason: FlowFailure};
export type FlowComplete =
 | {ok: true; selection: VerifiedDeskCentralSelection; accessToken: string; link: LinkIntent | null}
 | {ok: false; reason: FlowFailure | IdTokenFailure};

function isLinkIntent(value: unknown): value is LinkIntent {
 if (!value || typeof value !== 'object') return false;
 const v = value as Record<string, unknown>;
 return typeof v.userId === 'string' && /^[^\s\x00-\x1f\x7f]{1,255}$/u.test(v.userId) && isCompanyId(v.companyId);
}

export function createCentralOidcFlow({config, discovery, jwksKeys, pending, fetchImpl = fetch as FetchLike, clock = Date.now, random, findLinkedCompanies}: {
 config: CentralSsoConfig;
 discovery: () => Promise<OidcMetadata>;
 jwksKeys: (kid: string) => Promise<Jwk | null>;
 pending: PendingStore;
 fetchImpl?: FetchLike;
 clock?: () => number;
 random?: RandomBytes;
 /** Companies where this Central identity has a verified Supercharged link. Used when no company claim is configured. */
 findLinkedCompanies?: (issuer: string, subject: string) => Promise<string[]>;
}) {
 return {
  async start(options: {link?: LinkIntent} = {}): Promise<FlowStart> {
   if (!config.enabled) return {ok: false, reason: 'disabled'};
   if (options.link !== undefined && !isLinkIntent(options.link)) return {ok: false, reason: 'bad_request'};
   let meta: OidcMetadata;
   try {
    meta = await discovery();
   } catch {
    return {ok: false, reason: 'metadata'};
   }
   const pkce = createPkce(random);
   const state = randomToken(random);
   const nonce = randomToken(random);
   const record: PendingLogin = {codeVerifier: pkce.codeVerifier, nonce};
   if (options.link) record.link = {userId: options.link.userId, companyId: options.link.companyId};
   const stored = await pending.put(state, record, PENDING_TTL_MS);
   if (stored === false) return {ok: false, reason: 'session_unavailable'};
   const url = new URL(meta.authorizationEndpoint);
   url.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: CENTRAL_SCOPES,
    resource: config.resource ?? config.audience,
    state,
    nonce,
    code_challenge: pkce.codeChallenge,
    code_challenge_method: pkce.codeChallengeMethod,
   }).toString();
   return {ok: true, redirectUrl: url.href, state};
  },

  async complete(input: {query: Record<string, unknown>; cookieState: unknown}): Promise<FlowComplete> {
   if (!config.enabled) return {ok: false, reason: 'disabled'};
   const {query, cookieState} = input;
   // Provider errors are not echoed back; only a fixed reason is returned.
   if (query.error !== undefined) return {ok: false, reason: 'provider_error'};
   const {code, state} = query;
   if (typeof code !== 'string' || typeof state !== 'string' || code.length > MAX_PARAM || state.length > MAX_PARAM || code === '')
    return {ok: false, reason: 'bad_request'};
   // Browser binding: the state must match the host-only transaction cookie.
   if (!safeEqual(cookieState, state)) return {ok: false, reason: 'state_mismatch'};
   const record = await pending.take(state);
   if (!record) return {ok: false, reason: 'unknown_state'};

   let meta: OidcMetadata;
   try {
    meta = await discovery();
   } catch {
    return {ok: false, reason: 'metadata'};
   }

   let idToken: unknown;
   let accessToken: unknown;
   try {
    const res = await fetchImpl(meta.tokenEndpoint, {
     method: 'POST',
     headers: {'content-type': 'application/x-www-form-urlencoded', accept: 'application/json'},
     body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: config.redirectUri,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code_verifier: record.codeVerifier,
      resource: config.resource ?? config.audience,
     }),
     redirect: 'error',
     signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return {ok: false, reason: 'token_exchange'};
    const body = (await res.json()) as {id_token?: unknown; access_token?: unknown};
    idToken = body.id_token;
    accessToken = body.access_token;
   } catch {
    return {ok: false, reason: 'token_exchange'};
   }
   if (typeof idToken !== 'string') return {ok: false, reason: 'token_exchange'};
   // The access token is needed for Central's access check. It is kept in memory for this request only.
   if (typeof accessToken !== 'string' || accessToken === '' || accessToken.length > 8192) return {ok: false, reason: 'token_exchange'};

   const now = clock();
   const verified = await verifyIdToken(idToken, {
    issuer: config.issuer,
    // OIDC Core 3.1.3.7: the ID token's audience is this client. Logto issues it that way.
    audience: config.clientId,
    clientId: config.clientId,
    nonce: record.nonce,
    getKey: jwksKeys,
    now,
   });
   if (verified.ok === false) return {ok: false, reason: verified.reason};

   const subject = verified.claims.sub as string;
   const link = isLinkIntent(record.link) ? record.link : null;

   // The company comes from a verified claim, the server-stored link intent, or the user's single
   // verified link. Never from email, the browser or the query string.
   let companyId: unknown;
   if (config.companyClaim) {
    companyId = verified.claims[config.companyClaim];
    if (!isCompanyId(companyId)) return {ok: false, reason: 'company_claim'};
    if (link && link.companyId !== companyId) return {ok: false, reason: 'company_mismatch'};
   } else if (link) {
    companyId = link.companyId;
   } else {
    if (typeof findLinkedCompanies !== 'function') return {ok: false, reason: 'company_claim'};
    let companies: string[];
    try {
     companies = [...new Set(await findLinkedCompanies(config.issuer, subject))];
    } catch {
     return {ok: false, reason: 'no_local_account'};
    }
    if (companies.length === 0) return {ok: false, reason: 'no_local_account'};
    if (companies.length > 1) return {ok: false, reason: 'company_selection_required'};
    companyId = companies[0];
    if (!isCompanyId(companyId)) return {ok: false, reason: 'no_local_account'};
   }

   return {
    ok: true,
    selection: {
     issuer: config.issuer,
     subject,
     companyId: companyId as string,
     audience: 'supercharged',
     authority: 'central-verified',
     verifiedAt: new Date(now).toISOString(),
    },
    accessToken,
    link,
   };
  },
 };
}

/** Host-only, HttpOnly, Secure, SameSite=Lax transaction cookie. No Domain attribute. */
export function txnCookieHeader(state: string): string {
 return `${TXN_COOKIE}=${state}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`;
}

export function clearTxnCookieHeader(): string {
 return `${TXN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

/** Global logout target from config only. Central's logout parameters are not in the repo contract. */
export function globalLogoutUrl(config: CentralSsoConfig): string | null {
 return config.enabled && config.globalLogoutUrl ? config.globalLogoutUrl : null;
}

/** Where to send the browser after a local sign-out: CENTRAL_GLOBAL_LOGOUT_URL when set, else the
 * issuer's end_session_endpoint with client_id and post_logout_redirect_uri (Logto's RP-initiated logout).
 * Returns null when neither is available, so the caller falls back to the local landing page. */
export function centralLogoutRedirect(config: CentralSsoConfig, meta: OidcMetadata | null): string | null {
 if (!config.enabled) return null;
 if (config.globalLogoutUrl) return config.globalLogoutUrl;
 if (!meta?.endSessionEndpoint) return null;
 const url = new URL(meta.endSessionEndpoint);
 url.searchParams.set('client_id', config.clientId);
 url.searchParams.set('post_logout_redirect_uri', config.postLogoutRedirectUri);
 return url.href;
}
