/**
 * Internal service tokens (issue #194, part of the native sign-in work in #471).
 *
 * One Supercharged service (a background worker, a module, the Front Desk connected service) proves
 * who it is to another with a short-lived token that is signed, names one audience, carries the
 * scopes it was granted and is bound to one company. Central is not involved and never will be.
 *
 * Format: "st1.<payload>.<mac>", both parts base64url. The MAC is HMAC-SHA256 over a purpose label
 * and "st1.<payload>", keyed by the signing key named in the payload's kid.
 *
 * Checks when verifying, in order. The first failure decides, and nothing in the payload is trusted
 * before the MAC verifies:
 *   1. shape, and the key is known and not revoked
 *   2. MAC (constant-time compare)
 *   3. claims are well formed (version, ids, scopes, times)
 *   4. audience is this service
 *   5. issued-at is not in the future, not expired, lifetime at most MAX_TTL_SECONDS
 *   6. the policy still grants every scope to that issuer for this audience (least privilege, and
 *      taking a grant out of the policy revokes live tokens at once)
 *   7. the route's required scope is in the token
 *   8. the token id has not been used before (replay). It is spent only after 1 to 7 pass, so a
 *      forged or wrong-audience token cannot burn a real one.
 *
 * Pure: the clock, random ids and the replay store are passed in. No network, database or
 * environment access, and no error or result ever carries a key or a token.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const TOKEN_PREFIX = 'st1';
export const SIGNING_PURPOSE = 'titanzero.service-token.v1';
export const MAX_TTL_SECONDS = 300;
export const DEFAULT_TTL_SECONDS = 60;
export const CLOCK_SKEW_SECONDS = 30;
export const MIN_KEY_BYTES = 32;
const MAX_TOKEN_LENGTH = 4096;
const MAX_SCOPES = 16;

// Leave room for the longest token lifetime and clock skew without unsafe integer arithmetic.
const MAX_CLOCK_SECONDS = Number.MAX_SAFE_INTEGER - MAX_TTL_SECONDS - CLOCK_SKEW_SECONDS;
function validClock(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= MAX_CLOCK_SECONDS;
}

const KID = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const SERVICE_ID = /^[a-z][a-z0-9-]{0,47}$/;
const SCOPE = /^[a-z][a-z0-9_.:-]{0,63}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USER_ID = /^[A-Za-z0-9_-]{1,64}$/;
const JTI = /^[A-Za-z0-9_-]{22,64}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;

/** Signing keys. The active key signs; every key in the ring verifies, so keys can be rotated. */
export type ServiceKeyRing = Readonly<{ activeKid: string; keys: ReadonlyMap<string, Buffer> }>;

/**
 * Which service may call which audience with which scopes. Anything not listed is refused.
 * Shape: { [issuer]: { [audience]: [scope, ...] } }.
 */
export type ServicePolicy = Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;

export type ServiceTokenClaims = Readonly<{
  v: 1;
  kid: string;
  iss: string;
  aud: string;
  scope: readonly string[];
  cid: string;
  uid?: string;
  iat: number;
  exp: number;
  jti: string;
}>;

/** Records a token id until it expires. Returns false when the id was already used, or when it cannot record it. */
export interface ServiceTokenReplayStore {
  useOnce(jti: string, expiresAtSeconds: number): Promise<boolean>;
}

export type ServiceTokenFailure =
  | 'malformed'
  | 'unknown_key'
  | 'revoked_key'
  | 'bad_signature'
  | 'bad_claims'
  | 'invalid_clock'
  | 'wrong_audience'
  | 'not_yet_valid'
  | 'expired'
  | 'lifetime_too_long'
  | 'not_granted'
  | 'missing_scope'
  | 'replayed';

/** ok is a plain boolean so `if (!result.ok)` works without strict null checks. */
export type ServiceTokenResult = { ok: boolean; claims?: ServiceTokenClaims; reason?: ServiceTokenFailure };

/** Errors from config and issuing carry a stable code only, never a key or a token. */
export class ServiceTokenError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'ServiceTokenError';
    this.code = code;
  }
}

/**
 * Reads a key ring from "kid=secret,kid=secret". The first entry is the active signing key.
 * A secret is 64 or more hex characters (32 bytes or more). Returns null when unset, so the
 * feature is off; anything else that is wrong throws, so a bad setting fails at startup.
 */
export function parseServiceKeyRing(raw: string | undefined): ServiceKeyRing | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  const keys = new Map<string, Buffer>();
  let activeKid = '';
  for (const part of text.split(',')) {
    const entry = part.trim();
    const eq = entry.indexOf('=');
    if (eq <= 0) throw new ServiceTokenError('key_entry_malformed');
    const kid = entry.slice(0, eq);
    const secret = entry.slice(eq + 1);
    if (!KID.test(kid)) throw new ServiceTokenError('key_id_invalid');
    if (keys.has(kid)) throw new ServiceTokenError('key_id_duplicate');
    if (!/^[0-9a-f]+$/i.test(secret) || secret.length % 2 !== 0 || secret.length < MIN_KEY_BYTES * 2) {
      throw new ServiceTokenError('key_too_short_or_not_hex');
    }
    keys.set(kid, Buffer.from(secret, 'hex'));
    if (!activeKid) activeKid = kid;
  }
  return Object.freeze({ activeKid, keys });
}

/** Reads revoked key ids from "kid,kid". Unknown ids are allowed, so a key can be revoked before it is removed. */
export function parseRevokedKids(raw: string | undefined): ReadonlySet<string> {
  const out = new Set<string>();
  for (const part of (raw ?? '').split(',')) {
    const kid = part.trim();
    if (!kid) continue;
    if (!KID.test(kid)) throw new ServiceTokenError('key_id_invalid');
    out.add(kid);
  }
  return out;
}

/** Checks a policy's shape once, at startup. */
export function validateServicePolicy(policy: ServicePolicy): ServicePolicy {
  for (const [issuer, audiences] of Object.entries(policy)) {
    if (!SERVICE_ID.test(issuer)) throw new ServiceTokenError('policy_issuer_invalid');
    for (const [audience, scopes] of Object.entries(audiences)) {
      if (!SERVICE_ID.test(audience)) throw new ServiceTokenError('policy_audience_invalid');
      if (audience === issuer) throw new ServiceTokenError('policy_self_audience');
      if (!Array.isArray(scopes) || scopes.length === 0 || scopes.some((s) => typeof s !== 'string' || !SCOPE.test(s))) {
        throw new ServiceTokenError('policy_scope_invalid');
      }
    }
  }
  return policy;
}

function granted(policy: ServicePolicy, issuer: string, audience: string): readonly string[] {
  if (!Object.prototype.hasOwnProperty.call(policy, issuer)) return [];
  const audiences = policy[issuer];
  if (!Object.prototype.hasOwnProperty.call(audiences, audience)) return [];
  return audiences[audience];
}

function mac(key: Buffer, signingInput: string): Buffer {
  return createHmac('sha256', key).update(`${SIGNING_PURPOSE}\n${signingInput}`).digest();
}

export function newTokenId(): string {
  return randomBytes(18).toString('base64url');
}

export type IssueServiceTokenInput = {
  ring: ServiceKeyRing;
  policy: ServicePolicy;
  issuer: string;
  audience: string;
  scopes: readonly string[];
  /** The company the call acts for. Must come from a verified session or a server-side record, never from a client. */
  companyId: string;
  /** The signed-in user the call acts for, when there is one. */
  userId?: string;
  ttlSeconds?: number;
  nowSeconds: number;
  tokenId?: () => string;
};

/** Signs a token. Refuses scopes the policy does not grant, so a caller cannot ask for more than it has. */
export function issueServiceToken(input: IssueServiceTokenInput): string {
  const ttl = input.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > MAX_TTL_SECONDS) throw new ServiceTokenError('ttl_invalid');
  if (!validClock(input.nowSeconds)) throw new ServiceTokenError('clock_invalid');
  if (!SERVICE_ID.test(input.issuer) || !SERVICE_ID.test(input.audience)) throw new ServiceTokenError('service_id_invalid');
  if (!UUID.test(input.companyId)) throw new ServiceTokenError('company_id_invalid');
  if (input.userId !== undefined && !USER_ID.test(input.userId)) throw new ServiceTokenError('user_id_invalid');
  const scopes = [...new Set(input.scopes)].sort();
  if (scopes.length === 0 || scopes.length > MAX_SCOPES || scopes.some((s) => !SCOPE.test(s))) {
    throw new ServiceTokenError('scope_invalid');
  }
  const allowed = granted(input.policy, input.issuer, input.audience);
  if (scopes.some((s) => !allowed.includes(s))) throw new ServiceTokenError('scope_not_granted');
  const key = input.ring.keys.get(input.ring.activeKid);
  if (!key) throw new ServiceTokenError('active_key_missing');
  const jti = (input.tokenId ?? newTokenId)();
  if (!JTI.test(jti)) throw new ServiceTokenError('token_id_invalid');

  const claims: ServiceTokenClaims = {
    v: 1,
    kid: input.ring.activeKid,
    iss: input.issuer,
    aud: input.audience,
    scope: scopes,
    cid: input.companyId.toLowerCase(),
    ...(input.userId !== undefined ? { uid: input.userId } : {}),
    iat: input.nowSeconds,
    exp: input.nowSeconds + ttl,
    jti,
  };
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const signingInput = `${TOKEN_PREFIX}.${payload}`;
  return `${signingInput}.${mac(key, signingInput).toString('base64url')}`;
}

function readClaims(value: unknown): ServiceTokenClaims | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const c = value as Record<string, unknown>;
  const allowedKeys = new Set(['v', 'kid', 'iss', 'aud', 'scope', 'cid', 'uid', 'iat', 'exp', 'jti']);
  if (Object.keys(c).some((k) => !allowedKeys.has(k))) return null;
  if (c.v !== 1) return null;
  if (typeof c.kid !== 'string' || !KID.test(c.kid)) return null;
  if (typeof c.iss !== 'string' || !SERVICE_ID.test(c.iss)) return null;
  if (typeof c.aud !== 'string' || !SERVICE_ID.test(c.aud)) return null;
  if (typeof c.cid !== 'string' || !UUID.test(c.cid)) return null;
  if (c.uid !== undefined && (typeof c.uid !== 'string' || !USER_ID.test(c.uid))) return null;
  if (typeof c.jti !== 'string' || !JTI.test(c.jti)) return null;
  if (typeof c.iat !== 'number' || !validClock(c.iat)) return null;
  if (typeof c.exp !== 'number' || !Number.isSafeInteger(c.exp) || c.exp <= 0 || c.exp > Number.MAX_SAFE_INTEGER - CLOCK_SKEW_SECONDS) return null;
  if (!Array.isArray(c.scope) || c.scope.length === 0 || c.scope.length > MAX_SCOPES) return null;
  if (c.scope.some((s) => typeof s !== 'string' || !SCOPE.test(s))) return null;
  return c as unknown as ServiceTokenClaims;
}

export type VerifyServiceTokenInput = {
  token: string;
  ring: ServiceKeyRing;
  revokedKids?: ReadonlySet<string>;
  policy: ServicePolicy;
  /** This service's own id. A token for any other audience is refused. */
  audience: string;
  /** The scope the route needs. */
  requiredScope: string;
  nowSeconds: number;
  replay: ServiceTokenReplayStore;
};

export async function verifyServiceToken(input: VerifyServiceTokenInput): Promise<ServiceTokenResult> {
  const fail = (reason: ServiceTokenFailure): ServiceTokenResult => ({ ok: false, reason });
  const token = input.token;
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) return fail('malformed');
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX || !B64URL.test(parts[1]) || !B64URL.test(parts[2])) return fail('malformed');

  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return fail('malformed');
  }
  // Only the key id is read before the MAC, to pick the key. Nothing else is used until it verifies.
  const kid = decoded && typeof decoded === 'object' ? (decoded as Record<string, unknown>).kid : undefined;
  if (typeof kid !== 'string' || !KID.test(kid)) return fail('malformed');
  if (input.revokedKids?.has(kid)) return fail('revoked_key');
  const key = input.ring.keys.get(kid);
  if (!key) return fail('unknown_key');

  const expected = mac(key, `${parts[0]}.${parts[1]}`);
  const given = Buffer.from(parts[2], 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return fail('bad_signature');

  const claims = readClaims(decoded);
  if (!claims || claims.kid !== kid) return fail('bad_claims');
  if (claims.aud !== input.audience) return fail('wrong_audience');

  const now = input.nowSeconds;
  if (!validClock(now)) return fail('invalid_clock');
  if (claims.iat > now + CLOCK_SKEW_SECONDS) return fail('not_yet_valid');
  if (claims.exp <= now - CLOCK_SKEW_SECONDS || claims.exp <= claims.iat) return fail('expired');
  if (claims.exp - claims.iat > MAX_TTL_SECONDS) return fail('lifetime_too_long');

  const allowed = granted(input.policy, claims.iss, claims.aud);
  if (claims.scope.some((s) => !allowed.includes(s))) return fail('not_granted');
  if (!claims.scope.includes(input.requiredScope)) return fail('missing_scope');

  if (!(await input.replay.useOnce(claims.jti, claims.exp + CLOCK_SKEW_SECONDS))) return fail('replayed');
  return { ok: true, claims };
}

/**
 * Replay store kept in memory. Good for one process. Entries are swept on each use with the injected
 * clock. When full it refuses new ids (fails closed) rather than forgetting ones that are still live.
 * Several app instances need a shared store (see docs/INTERNAL_SERVICE_TOKENS.md).
 */
export function createMemoryReplayStore(options: { nowSeconds: () => number; maxEntries?: number }): ServiceTokenReplayStore {
  const maxEntries = options.maxEntries ?? 50_000;
  if (!Number.isInteger(maxEntries) || maxEntries < 1) throw new ServiceTokenError('max_entries_invalid');
  const seen = new Map<string, number>();
  return {
    async useOnce(jti: string, expiresAtSeconds: number): Promise<boolean> {
      const now = options.nowSeconds();
      if (!validClock(now) || !Number.isSafeInteger(expiresAtSeconds) || expiresAtSeconds <= now) {
        throw new ServiceTokenError('replay_clock_invalid');
      }
      for (const [id, expires] of seen) if (expires < now) seen.delete(id);
      if (seen.has(jti)) return false;
      if (seen.size >= maxEntries) return false;
      seen.set(jti, expiresAtSeconds);
      return true;
    },
  };
}
