/**
 * Route guard for internal service calls (issue #194). See docs/INTERNAL_SERVICE_TOKENS.md.
 *
 * The caller sends its token in the X-Titan-Service-Token header. A user's sign-in token is never
 * accepted here, and a service token is never accepted by the user sign-in guard, because they use
 * different headers and formats.
 *
 * After the token verifies (service-token.ts), the company comes from the token only:
 * - a company id anywhere in the request (header, query or top-level body) that differs is refused,
 *   so a caller cannot point a valid token at another company;
 * - when the token names a user, that user must still be a member of the company right now;
 * - every outcome is written as a receipt with the reason, issuer, audience, company and token id,
 *   never the token or a key.
 *
 * Framework-light: it only needs req.header/query/body and res.status().json(), so it works as
 * Express middleware and can be tested without Express.
 */
import {
  parseRevokedKids,
  parseServiceKeyRing,
  ServiceTokenError,
  validateServicePolicy,
  verifyServiceToken,
  type ServiceKeyRing,
  type ServicePolicy,
  type ServiceTokenClaims,
  type ServiceTokenReplayStore,
} from './service-token.ts';

export const SERVICE_TOKEN_HEADER = 'x-titan-service-token';
const COMPANY_HEADERS = ['x-company-id', 'x-tenant-id'];
const COMPANY_FIELDS = ['companyId', 'company_id', 'tenantId', 'tenant_id'];

export type ServiceAuthContext = Readonly<{
  issuer: string;
  companyId: string;
  userId?: string;
  scopes: readonly string[];
  tokenId: string;
}>;

export type ServiceAuthRequest = {
  header(name: string): string | undefined;
  query?: unknown;
  body?: unknown;
  serviceAuth?: ServiceAuthContext;
};

export type ServiceAuthResponse = {
  status(code: number): { json(body: unknown): unknown };
};

export type ServiceAuthReceipt = {
  outcome: 'allowed' | 'refused';
  reason: string;
  audience: string;
  scope: string;
  issuer?: string;
  companyId?: string;
  tokenId?: string;
};

export type ServiceTokenConfig = Readonly<{ ring: ServiceKeyRing; revokedKids: ReadonlySet<string> }>;

/** Reads SERVICE_TOKEN_KEYS and SERVICE_TOKEN_REVOKED_KIDS. Null when no keys are set (internal calls stay off). */
export function loadServiceTokenConfig(env: Record<string, string | undefined>): ServiceTokenConfig | null {
  const ring = parseServiceKeyRing(env.SERVICE_TOKEN_KEYS);
  if (!ring) return null;
  const revokedKids = parseRevokedKids(env.SERVICE_TOKEN_REVOKED_KIDS);
  if (revokedKids.has(ring.activeKid)) {
    // Signing with a revoked key would make every new token fail; refuse the setting instead.
    throw new ServiceTokenError('active_key_revoked');
  }
  return Object.freeze({ ring, revokedKids });
}

export type RequireServiceTokenOptions = {
  /** Null when internal calls are switched off: every request is refused with 503. */
  config: ServiceTokenConfig | null;
  policy: ServicePolicy;
  /** This service's own id. */
  audience: string;
  /** The one scope this route needs. */
  scope: string;
  replay: ServiceTokenReplayStore;
  nowSeconds: () => number;
  /** True when the user is an active member of the company now. Required when a token names a user. */
  isMember: (userId: string, companyId: string) => Promise<boolean>;
  /** Refuse tokens that do not name a user. For routes that act only on a person's behalf. */
  requireUser?: boolean;
  receipt?: (entry: ServiceAuthReceipt) => void;
};

function companyIdsIn(req: ServiceAuthRequest): unknown[] {
  const found: unknown[] = [];
  for (const name of COMPANY_HEADERS) {
    const value = req.header(name);
    if (value !== undefined) found.push(value);
  }
  for (const source of [req.query, req.body]) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) continue;
    for (const field of COMPANY_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(source, field)) {
        found.push((source as Record<string, unknown>)[field]);
      }
    }
  }
  return found;
}

export function requireServiceToken(options: RequireServiceTokenOptions) {
  const policy = validateServicePolicy(options.policy);
  const { audience, scope } = options;
  const write = (entry: Omit<ServiceAuthReceipt, 'audience' | 'scope'>) => {
    try {
      options.receipt?.({ ...entry, audience, scope });
    } catch {
      // A broken log sink must not change the answer.
    }
  };

  return async function serviceTokenGuard(req: ServiceAuthRequest, res: ServiceAuthResponse, next: (err?: unknown) => void) {
    const refuse = (status: number, error: string, reason: string, claims?: ServiceTokenClaims) => {
      write({ outcome: 'refused', reason, issuer: claims?.iss, companyId: claims?.cid, tokenId: claims?.jti });
      res.status(status).json({ error });
    };
    try {
      // Never let an earlier guard invocation supply authority to this one.
      delete req.serviceAuth;
      if (!options.config) return refuse(503, 'service_auth_disabled', 'disabled');
      const token = req.header(SERVICE_TOKEN_HEADER);
      if (!token) return refuse(401, 'service_token_invalid', 'missing');

      const result = await verifyServiceToken({
        token,
        ring: options.config.ring,
        revokedKids: options.config.revokedKids,
        policy,
        audience,
        requiredScope: scope,
        nowSeconds: options.nowSeconds(),
        replay: options.replay,
      });
      // One answer for every token fault, so a caller cannot probe which check failed. The receipt has the reason.
      if (!result.ok || !result.claims) return refuse(401, 'service_token_invalid', result.reason ?? 'invalid');
      const claims = result.claims;

      const companyId = claims.cid.toLowerCase();
      if (companyIdsIn(req).some((id) => typeof id !== 'string' || id.toLowerCase() !== companyId)) {
        return refuse(403, 'company_mismatch', 'company_mismatch', claims);
      }
      if (options.requireUser && claims.uid === undefined) return refuse(403, 'user_required', 'user_required', claims);
      if (claims.uid !== undefined && !(await options.isMember(claims.uid, companyId))) {
        return refuse(403, 'not_a_member', 'not_a_member', claims);
      }

      req.serviceAuth = Object.freeze({
        issuer: claims.iss,
        companyId,
        ...(claims.uid !== undefined ? { userId: claims.uid } : {}),
        scopes: Object.freeze([...claims.scope]),
        tokenId: claims.jti,
      });
      write({ outcome: 'allowed', reason: 'ok', issuer: claims.iss, companyId, tokenId: claims.jti });
      return next();
    } catch {
      // A store or membership failure fails closed.
      return refuse(503, 'service_auth_unavailable', 'error');
    }
  };
}
