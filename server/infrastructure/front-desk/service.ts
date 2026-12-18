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
 * - Free AI spending cap (Front Desk #542): every model call goes through the meter (free-ai-budget.ts). It reserves
 *   the most the call could cost against the site, company and global monthly caps before the provider is contacted.
 *   The site and company come from the stored connection, never from the request. At a cap the answer is a signed
 *   allowance_exhausted, so the plugin carries on with local answers.
 */
import {randomUUID} from 'node:crypto';
import {summarizeMonthlyInsight} from './monthly-insight.ts';
import {parsePaidCommand, validatePaidResult, type PaidCommand, type PaidDispatch, type SitePrincipal} from './paid-command.ts';
import {
 AI_CONTRACT, AI_CONTRACTS, CONSENT_VERSIONS, CODE_PATTERN, ENTITLEMENTS_CONTRACT, FEATURE_SCOPES, MAX_AI_REQUEST_BYTES, MAX_PAIRING_REQUEST_BYTES,
 NONCE_PATTERN, PAIRING_CODE_TTL_MS, PAIRING_CONTRACT, SIGNATURE_WINDOW_S, SITE_PATTERN, NO_USAGE,
 SITE_SECRET_PATTERN, aiResponseBody, entitlementsBody, freshTimestamp, generatePairingCode, generateSiteSecret, isPlanLevel,
 lowerHeaders, pairingAssertionBody, pairingCodeHash, safeEqualString, scopesGranted, signedHeaders, verifyRequestSignature,
 type AiStatus, type PlanLevel, type Usage,
} from './contract.ts';
import {chatInputBound, embeddingInputBound, type FreeAiMeter, type MeterResult, type RefusalReason} from './free-ai-budget.ts';
import {answerMessages, FRONT_DESK_EMBEDDING_MODEL, FRONT_DESK_MAX_OUTPUT_TOKENS} from './openai-model.ts';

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

export type ModelInfo = {provider: string; chatModel: string; embeddingModel: string; maxOutputTokens: number};

/** Hosted plan level per company (migrations/0038_tzfd_company_plans.sql). Set only by a platform admin. */
export interface FrontDeskPlanStore {
 /** The stored level, or null when the company has none (which reads as free). */
 planLevel(companyId: string): Promise<string | null>;
 setPlanLevel(companyId: string, level: PlanLevel, updatedBy: string): Promise<void>;
}

export interface FrontDeskModel {
 /** Which models run and the output ceiling, so the spending meter can reserve before the call. */
 info?: ModelInfo;
 answer(input: {question: string; lang: string}): Promise<{text: string; tokensIn?: number; tokensOut?: number; modelVersion?: string | null; requestId?: string | null}>;
 embed(text: string): Promise<{embedding: number[]; tokens?: number; modelVersion?: string | null; requestId?: string | null}>;
}

const DEFAULT_MODEL_INFO: ModelInfo = {provider: 'openai', chatModel: 'gpt-4o-mini', embeddingModel: FRONT_DESK_EMBEDDING_MODEL, maxOutputTokens: FRONT_DESK_MAX_OUTPUT_TOKENS};

/** Signed data sent with allowance_exhausted, so the plugin can tell a cap from a pause. No amounts. */
const EXHAUSTED_REASON: Partial<Record<RefusalReason, string>> = {
 paused: 'paused', site_cap: 'site_cap', company_cap: 'company_cap', global_cap: 'service_cap', site_requests: 'site_requests',
};

export type Crypto = {encrypt(plain: string): string; decrypt(stored: string): string};
export type HttpAnswer = {status: number; headers: Record<string, string>; body: string};

const json = (status: number, value: unknown): HttpAnswer => ({
 status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}, body: JSON.stringify(value),
});
const MAX_TEXT = 2000;
const LANG = /^[a-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})?$/;

export function createFrontDeskService({store, plans = null, crypto, model, meter, featureEndpoint, clock = Date.now, allowRequest = () => true, paidAccess, paidGrant, paidDispatch}: {
 store: FrontDeskStore;
 /** Plan levels for tzfd-entitlements/1. Null: the plan check answers 503 and the site keeps its cached level. */
 plans?: FrontDeskPlanStore | null;
 crypto: Crypto;
 model: FrontDeskModel | null;
 /** The Free AI spending meter (Front Desk #542). Every model call goes through it; without it no model is called. */
 meter: FreeAiMeter | null;
 /** https URL of the AI endpoint, sent to the plugin inside the signed pairing answer. */
 featureEndpoint: string;
 clock?: () => number;
 /** Per-site request budget. False answers allowance_exhausted. */
 allowRequest?: (siteId: string) => boolean;
 /** Current native subscription authority, independent of the legacy product-level projection. */
 paidAccess?: (companyId: string) => Promise<boolean>;
 /** Persisted, explicit site grant for this operation; never infer it from a human role or request body. */
 paidGrant?: (principal: SitePrincipal, command: PaidCommand) => Promise<boolean>;
 /** Trusted shared-workforce adapter; absent until real site-scoped execution is mounted. */
 paidDispatch?: PaidDispatch;
}) {
 const nowSeconds = () => Math.floor(clock() / 1000);
 // A valid signature authenticates the original connection, not a replacement
 // which may have been paired while a nonce, plan or provider call was pending.
 async function liveBinding(site: string, original: ActiveConnection): Promise<HttpAnswer | null> {
  try {
   const current = await store.findActiveBySite(site);
   return current && current.id === original.id && current.companyId === original.companyId &&
    current.secretCiphertext === original.secretCiphertext ? null : json(401, {error: 'unauthorised'});
  } catch {
   // A temporary lookup failure is not proof that pairing was revoked.
   return json(503, {error: 'unavailable'});
  }
 }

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

  /** GET plan check (tzfd-entitlements/1). Verify bearer/nonce and sign the unchanged v1 response body. */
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
   if (!(await store.useNonce(site, nonce, new Date((now + 2 * SIGNATURE_WINDOW_S + 60) * 1000)))) return json(409, {error: 'replayed'});
   if (!plans) return json(503, {error: 'unavailable'});
   const stored = await plans.planLevel(connection.companyId);
   const level: PlanLevel = isPlanLevel(stored) ? stored : 'free';
   await store.touch(connection.id).catch(() => undefined);
   const invalid = await liveBinding(site, connection);
   if (invalid) return invalid;
   const body = entitlementsBody(site, level);
   return {status: 200, headers: signedHeaders(secret, nonce, body, nowSeconds(), ENTITLEMENTS_CONTRACT), body};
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
   const requestNonce = check.nonce;
   const bound = connection;
   // The nonce is spent only after the signature is good, so a forger cannot burn a real nonce.
   // Future-skewed timestamps remain valid for up to two signature windows after receipt.
   const fresh = await store.useNonce(site, check.nonce, new Date((now + 2 * SIGNATURE_WINDOW_S + 60) * 1000));
   if (!fresh) return json(401, {error: 'unauthorised'});

   const headerContract = h['x-tzfd-contract'] ?? '';
   const contract = AI_CONTRACTS.includes(headerContract) ? headerContract : AI_CONTRACT;
   const answer = (status: AiStatus, data: Record<string, unknown> = {}, usage: Usage = NO_USAGE): HttpAnswer => {
    const out = aiResponseBody(site, status, data, usage, contract);
    return {status: 200, headers: signedHeaders(secret, check.nonce, out, nowSeconds(), contract), body: out};
   };

   if (!AI_CONTRACTS.includes(headerContract)) return answer('contract_unsupported');
   let req: Record<string, unknown>;
   try {
    const parsed = JSON.parse(body);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return answer('service_error');
    req = parsed as Record<string, unknown>;
   } catch {
    return answer('service_error');
   }
   if (req.contract !== contract) return answer('contract_unsupported');
   // The signed body must name the same site as the header.
   if (req.site !== site) return json(401, {error: 'unauthorised'});
   const consent = req.consent as Record<string, unknown> | undefined;
   const feature = typeof req.feature === 'string' ? req.feature : '';
   if (!consent || !CONSENT_VERSIONS.includes(String(consent.version)) || !Object.prototype.hasOwnProperty.call(FEATURE_SCOPES, feature) || !scopesGranted(feature, consent.scopes))
    return answer('service_error');
   const payload = req.payload && typeof req.payload === 'object' && !Array.isArray(req.payload) ? req.payload as Record<string, unknown> : {};

   await store.touch(connection.id).catch(() => undefined);
   const invalid = await liveBinding(site, bound);
   if (invalid) return invalid;
   if (!allowRequest(site)) return answer('allowance_exhausted', {reason: 'rate_limited'});
   // A paid caller's claimed company or cached plan is never authoritative. Check the
   // live stored plan for the authenticated site, independently of the WordPress UI.
   // Site admission is distinct from human actor authorization; neither a cached plan nor a signed scope alone grants execution.
   if (feature === 'assistant.turn' || feature === 'agent.run') {
    let level: string | null;
    try { level = plans ? await plans.planLevel(bound.companyId) : null; }
    catch { return answer('service_error', {reason: 'plan_unavailable'}); }
    if (!plans) return answer('service_error', {reason: 'plan_unavailable'});
    const invalidPlanBinding = await liveBinding(site, bound);
    if (invalidPlanBinding) return invalidPlanBinding;
    if (level !== 'agent_team' && !(feature === 'assistant.turn' && level === 'assistant')) {
     return answer('service_error', {reason: 'plan_required'});
    }
    if (paidAccess) {
     try { if ((await paidAccess(bound.companyId)) !== true) return answer('service_error', {reason: 'plan_required'}); }
     catch { return answer('service_error', {reason: 'plan_unavailable'}); }
     const invalidAfterSubscription = await liveBinding(site, bound);
     if (invalidAfterSubscription) return invalidAfterSubscription;
    }
    if (!paidDispatch || !paidAccess || !paidGrant) return answer('service_error', {reason: 'feature_unavailable'});
    const command = parsePaidCommand(feature, payload);
    if (!command) return answer('service_error', {reason: 'invalid_payload'});
    const principal: SitePrincipal = Object.freeze({kind:'front_desk_site', companyId:bound.companyId, connectionId:bound.id, siteId:site});
    const authorize = async (): Promise<boolean> => {
     try {
      if (await liveBinding(site, bound)) return false;
      const current = await plans.planLevel(bound.companyId);
      if (current !== 'agent_team' && !(feature === 'assistant.turn' && current === 'assistant')) return false;
      if ((await paidAccess(bound.companyId)) !== true || (await paidGrant(principal, command)) !== true) return false;
      return !(await liveBinding(site, bound));
     } catch { return false; }
    };
    if (!(await authorize())) return answer('service_error', {reason: 'permission_denied'});
    try {
     const result = validatePaidResult(command, await paidDispatch({principal, command, authorize}));
     if (!(await authorize())) return answer('service_error', {reason: 'permission_denied'});
     if (!result) return answer('service_error', {reason: 'service_unavailable'});
     return result.kind === 'draft'
      ? answer('ok', {kind:'draft', text:result.text, run_id:result.runId}, result.usage)
      : answer('ok', {kind:'run', run_id:result.runId, state:result.state, ...(result.summary?{summary:result.summary}:{})}, result.usage);
    } catch { return answer('service_error', {reason: 'service_unavailable'}); }
   }
   // Bounded aggregate reports are deterministic, even without a model or spend meter.
   if (feature === 'insight.monthly') {
    const summary = summarizeMonthlyInsight(payload);
    return summary === null ? answer('service_error', {reason: 'invalid_payload'}) : answer('ok', {summary}, NO_USAGE);
   }
   // Never send an unsupported batch request to the Free model provider.
   if (feature !== 'faq.answer' && feature !== 'faq.embed_query') return answer('service_error', {reason: 'feature_unavailable'});
   if (!model || !meter) return answer('service_error');
   const m = model;
   const fm = meter;
   const info = m.info ?? DEFAULT_MODEL_INFO;

   /** Runs one metered model call, with bounded retries. Each attempt is reserved before it is sent. */
   async function metered<T>(name: string, inputBound: number, outputBound: number, call: () => Promise<{value: T; usage: {inputTokens?: number; outputTokens?: number; modelVersion?: string | null; requestId?: string | null}}>): Promise<MeterResult<T>> {
    let last: MeterResult<T> = {ok: false, reason: 'paused'};
    for (let attempt = 1; attempt <= fm.config.maxAttempts; attempt++) {
     last = await fm.run({
      siteId: site, companyId: bound.companyId, connectionId: bound.id, feature, nonce: requestNonce,
      attempt, model: name, inputTokensBound: inputBound, outputTokensBound: outputBound,
     }, call);
     if (last.ok === true) return last;
     const failed = last as {ok: false; reason: string; retryable?: boolean};
     if (failed.reason !== 'call_failed' || failed.retryable !== true) return last;
    }
    return last;
   }
   const refused = (r: MeterResult<unknown>): HttpAnswer => {
    if (r.ok === true) return answer('service_error');
    const reason = EXHAUSTED_REASON[(r as {reason: string}).reason as RefusalReason];
    return reason ? answer('allowance_exhausted', {reason}) : answer('service_error');
   };

   try {
    if (feature === 'faq.answer') {
     const question = typeof payload.question === 'string' ? payload.question.trim() : '';
     const lang = typeof payload.lang === 'string' && LANG.test(payload.lang) ? payload.lang : 'en';
     if (question === '' || question.length > MAX_TEXT) return answer('service_error');
     const r = await metered(info.chatModel, chatInputBound(answerMessages(question, lang)), info.maxOutputTokens, async () => {
      const out = await m.answer({question, lang});
      return {value: out, usage: {inputTokens: out.tokensIn, outputTokens: out.tokensOut, modelVersion: out.modelVersion, requestId: out.requestId}};
     });
     if (r.ok !== true) return refused(r);
     // The meter has already settled the provider receipt. Do not release its
     // content to a site whose original binding was revoked or replaced.
     const invalidAfterCall = await liveBinding(site, bound);
     if (invalidAfterCall) return invalidAfterCall;
     const text = typeof r.value.text === 'string' ? r.value.text.trim().slice(0, MAX_TEXT) : '';
     if (text === '') return answer('service_error');
     return answer('ok', {answer: text}, {...NO_USAGE, tokens_in: safeInt(r.value.tokensIn), tokens_out: safeInt(r.value.tokensOut)});
    }
    if (feature === 'faq.embed_query') {
     const raw = typeof payload.text === 'string' ? payload.text : typeof payload.question === 'string' ? payload.question : '';
     const text = raw.trim();
     if (text === '' || text.length > MAX_TEXT) return answer('service_error');
     const r = await metered(info.embeddingModel, embeddingInputBound(text), 0, async () => {
      const out = await m.embed(text);
      return {value: out, usage: {inputTokens: out.tokens, outputTokens: 0, modelVersion: out.modelVersion, requestId: out.requestId}};
     });
     if (r.ok !== true) return refused(r);
     const invalidAfterCall = await liveBinding(site, bound);
     if (invalidAfterCall) return invalidAfterCall;
     const out = r.value;
     if (!Array.isArray(out.embedding) || out.embedding.length === 0 || out.embedding.length > 3072 ||
      out.embedding.some(n => typeof n !== 'number' || !Number.isFinite(n) || !Number.isFinite(n * 1e6))) return answer('service_error');
     const embedding = out.embedding.map(n => Math.round(n * 1e6) / 1e6);
     return answer('ok', {embedding}, {...NO_USAGE, embedding_tokens: safeInt(out.tokens)});
    }
   } catch {
    return answer('service_error');
   }
   return answer('service_error');
  },
 };
}

function safeInt(n: unknown): number {
 return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : 0;
}
