/** Supercharged's side of the Front Desk connection: pairing, the hosted AI endpoint and the admin
 * actions that create a site connection. Framework-free; the Express wiring is in
 * server/routes/core/front-desk-routes.ts and the Postgres store in ./store-pg.ts.
 *
 * Trust rules:
 * - The pairing request is not signed by the plugin. The single-use code (hashed, 24-hour expiry) is the
 *   proof. The answer is signed with the per-site secret that the admin copied into wp-config.php, so a
 *   site without that secret cannot accept the pairing.
 * - An AI request is trusted only after its HMAC, timestamp window and single-use nonce check out,
 *   for an active connection found by site id. Errors before that point are unsigned and say nothing.
 * - Secrets are stored encrypted and shown once, when the connection is created.
 */
import {randomUUID} from 'node:crypto';
import {
 AI_CONTRACT, CONSENT_VERSION, CODE_PATTERN, ENTITLEMENTS_CONTRACT, FEATURE_SCOPES, MAX_AI_REQUEST_BYTES, MAX_PAIRING_REQUEST_BYTES,
 NONCE_PATTERN, PAIRING_CODE_TTL_MS, PAIRING_CONTRACT, SIGNATURE_WINDOW_S, SITE_PATTERN, NO_USAGE,
 SITE_SECRET_PATTERN, aiResponseBody, entitlementsBody, freshTimestamp, generatePairingCode, generateSiteSecret, isPlanLevel,
 lowerHeaders, pairingAssertionBody, pairingCodeHash, safeEqualString, scopesGranted, signedHeaders, verifyRequestSignature,
 type AiStatus, type PlanLevel, type Usage,
} from './contract.ts';

export type ActiveConnection = {id: string; companyId: string; secretCiphertext: string};
export type ConnectionSummary = {
 id: string; label: string; status: 'pending' | 'active' | 'revoked'; siteId: string | null;
 createdAt: string; pairedAt: string | null; lastUsedAt: string | null; pairingExpiresAt: string | null;
};
export type ClaimResult = {ok: true; connection: ActiveConnection} | {ok: false; reason: 'unknown_code' | 'site_in_use' | 'site_mismatch'};

export interface FrontDeskStore {
 createConnection(row: {id: string; companyId: string; label: string; secretCiphertext: string; pairingCodeHash: string; pairingExpiresAt: Date; createdBy: string}): Promise<void>;
 listConnections(companyId: string): Promise<ConnectionSummary[]>;
 setPairingCode(companyId: string, id: string, codeHash: string, expiresAt: Date): Promise<boolean>;
 revokeConnection(companyId: string, id: string): Promise<boolean>;
 /** Atomic: consumes a live code and binds the site to that connection. */
 claimPairing(codeHash: string, siteId: string): Promise<ClaimResult>;
 findActiveBySite(siteId: string): Promise<ActiveConnection | null>;
 /** Records a nonce for the site. False when it was already used. */
 useNonce(siteId: string, nonce: string, expiresAt: Date): Promise<boolean>;
 touch(id: string): Promise<void>;
}

/** Hosted plan level per company (migrations/0038_tzfd_company_plans.sql). Set only by a platform admin. */
export interface FrontDeskPlanStore {
 /** The stored level, or null when the company has none (which reads as free). */
 planLevel(companyId: string): Promise<string | null>;
 setPlanLevel(companyId: string, level: PlanLevel, updatedBy: string): Promise<void>;
}

export interface FrontDeskModel {
 answer(input: {question: string; lang: string}): Promise<{text: string; tokensIn: number; tokensOut: number}>;
 embed(text: string): Promise<{embedding: number[]; tokens: number}>;
}

export type Crypto = {encrypt(plain: string): string; decrypt(stored: string): string};
export type HttpAnswer = {status: number; headers: Record<string, string>; body: string};

const json = (status: number, value: unknown): HttpAnswer => ({
 status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}, body: JSON.stringify(value),
});
const MAX_TEXT = 2000;
const LANG = /^[a-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})?$/;

export function createFrontDeskService({store, plans = null, crypto, model, featureEndpoint, clock = Date.now, allowRequest = () => true}: {
 store: FrontDeskStore;
 /** Plan levels for tzfd-entitlements/1. Null: the plan check answers 503 and the site keeps its cached level. */
 plans?: FrontDeskPlanStore | null;
 crypto: Crypto;
 model: FrontDeskModel | null;
 /** https URL of the AI endpoint, sent to the plugin inside the signed pairing answer. */
 featureEndpoint: string;
 clock?: () => number;
 /** Per-site request budget. False answers allowance_exhausted. */
 allowRequest?: (siteId: string) => boolean;
}) {
 const nowSeconds = () => Math.floor(clock() / 1000);

 return {
  /** Admin: a new WordPress site connection. The secret and code are returned once and never again. */
  async createConnection(companyId: string, createdBy: string, label: unknown) {
   const id = randomUUID();
   const siteSecret = generateSiteSecret();
   const pairingCode = generatePairingCode();
   const pairingExpiresAt = new Date(clock() + PAIRING_CODE_TTL_MS);
   const cleanLabel = typeof label === 'string' ? label.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120) : '';
   await store.createConnection({
    id, companyId, label: cleanLabel, createdBy,
    secretCiphertext: crypto.encrypt(siteSecret),
    pairingCodeHash: pairingCodeHash(pairingCode),
    pairingExpiresAt,
   });
   return {id, label: cleanLabel, siteSecret, pairingCode, pairingExpiresAt: pairingExpiresAt.toISOString()};
  },

  /** Admin: a fresh single-use code for an existing connection (same secret), for example to re-pair. */
  async newPairingCode(companyId: string, id: string) {
   const pairingCode = generatePairingCode();
   const pairingExpiresAt = new Date(clock() + PAIRING_CODE_TTL_MS);
   const ok = await store.setPairingCode(companyId, id, pairingCodeHash(pairingCode), pairingExpiresAt);
   return ok ? {pairingCode, pairingExpiresAt: pairingExpiresAt.toISOString()} : null;
  },

  listConnections: (companyId: string) => store.listConnections(companyId),
  revokeConnection: (companyId: string, id: string) => store.revokeConnection(companyId, id),

  /** POST pairing endpoint (central-pairing/1). */
  async pair(rawBody: string, headers: Record<string, unknown>): Promise<HttpAnswer> {
   if (typeof rawBody !== 'string' || rawBody === '' || Buffer.byteLength(rawBody) > MAX_PAIRING_REQUEST_BYTES) return json(400, {error: 'bad_request'});
   const h = lowerHeaders(headers);
   if (h['x-tzfd-contract'] !== undefined && h['x-tzfd-contract'] !== PAIRING_CONTRACT) return json(400, {error: 'contract_unsupported'});
   let req: Record<string, unknown>;
   try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json(400, {error: 'bad_request'});
    req = parsed as Record<string, unknown>;
   } catch {
    return json(400, {error: 'bad_request'});
   }
   if (req.contract !== PAIRING_CONTRACT) return json(400, {error: 'contract_unsupported'});
   const {site, nonce, code} = req;
   if (typeof site !== 'string' || !SITE_PATTERN.test(site) || typeof nonce !== 'string' || !NONCE_PATTERN.test(nonce) ||
    typeof code !== 'string' || !CODE_PATTERN.test(code)) return json(400, {error: 'bad_request'});

   const claim = await store.claimPairing(pairingCodeHash(code), site);
   if (claim.ok === false) {
    if (claim.reason === 'unknown_code') return json(404, {error: 'invalid_code'});
    return json(409, {error: claim.reason});
   }
   let secret: string;
   try {
    secret = crypto.decrypt(claim.connection.secretCiphertext);
   } catch {
    return json(503, {error: 'unavailable'});
   }
   const now = nowSeconds();
   const body = pairingAssertionBody({site, companyId: claim.connection.companyId, nonce, nowSeconds: now, featureEndpoint});
   const signed = signedHeaders(secret, nonce, body, now);
   signed['X-TZFD-Contract'] = PAIRING_CONTRACT;
   return {status: 200, headers: signed, body};
  },

  /** GET plan check (tzfd-entitlements/1). Unsigned answer; the bearer secret and single-use nonce are the proof. */
  async entitlements(headers: Record<string, unknown>): Promise<HttpAnswer> {
   const h = lowerHeaders(headers);
   if (h['x-tzfd-contract'] !== ENTITLEMENTS_CONTRACT) return json(400, {error: 'contract_unsupported'});
   const site = h['x-tzfd-site'] ?? '';
   const bearer = /^Bearer ([0-9a-f]{64})$/.exec(h['authorization'] ?? '');
   if (!SITE_PATTERN.test(site) || !bearer) return json(401, {error: 'unauthorised'});
   const connection = await store.findActiveBySite(site);
   if (!connection) return json(401, {error: 'unauthorised'});
   let secret: string;
   try {
    secret = crypto.decrypt(connection.secretCiphertext);
   } catch {
    return json(503, {error: 'unavailable'});
   }
   if (!SITE_SECRET_PATTERN.test(secret) || !safeEqualString(secret, bearer[1])) return json(401, {error: 'unauthorised'});
   const now = nowSeconds();
   // 400, not 401: the plugin ends the pairing on a 401, and a clock or nonce fault must not do that.
   if (!freshTimestamp(h['x-tzfd-timestamp'] ?? '', now)) return json(400, {error: 'stale'});
   const nonce = h['x-tzfd-nonce'] ?? '';
   if (!NONCE_PATTERN.test(nonce)) return json(400, {error: 'nonce_invalid'});
   if (!(await store.useNonce(site, nonce, new Date((now + SIGNATURE_WINDOW_S + 60) * 1000)))) return json(409, {error: 'replayed'});
   if (!plans) return json(503, {error: 'unavailable'});
   const stored = await plans.planLevel(connection.companyId);
   const level: PlanLevel = isPlanLevel(stored) ? stored : 'free';
   await store.touch(connection.id).catch(() => undefined);
   return {status: 200, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}, body: entitlementsBody(site, level)};
  },

  /** Platform admin: a company's Front Desk plan level. */
  async getPlanLevel(companyId: string): Promise<PlanLevel | null> {
   if (!plans) return null;
   const stored = await plans.planLevel(companyId);
   return isPlanLevel(stored) ? stored : 'free';
  },

  /** Platform admin: set a company's Front Desk plan level. False when the level is not one of the three. */
  async setPlanLevel(companyId: string, level: unknown, updatedBy: string): Promise<boolean> {
   if (!plans || !isPlanLevel(level)) return false;
   await plans.setPlanLevel(companyId, level, updatedBy);
   return true;
  },

  /** POST AI endpoint (tzfd-ai/1). */
  async handleAi(rawBody: unknown, headers: Record<string, unknown>): Promise<HttpAnswer> {
   const body = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
   if (typeof body !== 'string' || body === '') return json(400, {error: 'bad_request'});
   if (Buffer.byteLength(body) > MAX_AI_REQUEST_BYTES) return json(413, {error: 'too_large'});
   const h = lowerHeaders(headers);
   const site = h['x-tzfd-site'] ?? '';
   if (!SITE_PATTERN.test(site)) return json(401, {error: 'unauthorised'});
   const connection = await store.findActiveBySite(site);
   if (!connection) return json(401, {error: 'unauthorised'});
   let secret: string;
   try {
    secret = crypto.decrypt(connection.secretCiphertext);
   } catch {
    return json(503, {error: 'unavailable'});
   }
   const now = nowSeconds();
   const check = verifyRequestSignature(secret, h, body, now);
   if (check.ok === false) return json(401, {error: 'unauthorised'});
   // The nonce is spent only after the signature is good, so a forger cannot burn a real nonce.
   const fresh = await store.useNonce(site, check.nonce, new Date((now + SIGNATURE_WINDOW_S + 60) * 1000));
   if (!fresh) return json(401, {error: 'unauthorised'});

   const answer = (status: AiStatus, data: Record<string, unknown> = {}, usage: Usage = NO_USAGE): HttpAnswer => {
    const out = aiResponseBody(site, status, data, usage);
    return {status: 200, headers: signedHeaders(secret, check.nonce, out, nowSeconds()), body: out};
   };

   if (h['x-tzfd-contract'] !== AI_CONTRACT) return answer('contract_unsupported');
   let req: Record<string, unknown>;
   try {
    const parsed = JSON.parse(body);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return answer('service_error');
    req = parsed as Record<string, unknown>;
   } catch {
    return answer('service_error');
   }
   if (req.contract !== AI_CONTRACT) return answer('contract_unsupported');
   // The signed body must name the same site as the header.
   if (req.site !== site) return json(401, {error: 'unauthorised'});
   const consent = req.consent as Record<string, unknown> | undefined;
   const feature = typeof req.feature === 'string' ? req.feature : '';
   if (!consent || consent.version !== CONSENT_VERSION || !FEATURE_SCOPES[feature] || !scopesGranted(feature, consent.scopes))
    return answer('service_error');
   const payload = req.payload && typeof req.payload === 'object' && !Array.isArray(req.payload) ? req.payload as Record<string, unknown> : {};

   await store.touch(connection.id).catch(() => undefined);
   if (!allowRequest(site)) return answer('allowance_exhausted');
   if (!model) return answer('service_error');

   try {
    if (feature === 'faq.answer') {
     const question = typeof payload.question === 'string' ? payload.question.trim() : '';
     const lang = typeof payload.lang === 'string' && LANG.test(payload.lang) ? payload.lang : 'en';
     if (question === '' || question.length > MAX_TEXT) return answer('service_error');
     const out = await model.answer({question, lang});
     const text = typeof out.text === 'string' ? out.text.trim().slice(0, MAX_TEXT) : '';
     if (text === '') return answer('service_error');
     return answer('ok', {answer: text}, {...NO_USAGE, tokens_in: safeInt(out.tokensIn), tokens_out: safeInt(out.tokensOut)});
    }
    if (feature === 'faq.embed_query') {
     const raw = typeof payload.text === 'string' ? payload.text : typeof payload.question === 'string' ? payload.question : '';
     const text = raw.trim();
     if (text === '' || text.length > MAX_TEXT) return answer('service_error');
     const out = await model.embed(text);
     if (!Array.isArray(out.embedding) || out.embedding.length === 0 || out.embedding.length > 3072) return answer('service_error');
     const embedding = out.embedding.map((n) => (Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : 0));
     return answer('ok', {embedding}, {...NO_USAGE, embedding_tokens: safeInt(out.tokens)});
    }
   } catch {
    return answer('service_error');
   }
   // faq.suggest_batch, insight.monthly, assistant.turn and agent.run have no payload contract yet.
   return answer('service_error');
  },
 };
}

function safeInt(n: unknown): number {
 return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : 0;
}
