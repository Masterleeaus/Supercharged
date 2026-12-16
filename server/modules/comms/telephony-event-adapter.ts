/**
 * Provider-neutral signed telephony events (issue #328).
 *
 * A telephony provider (or a hosted voice channel) posts events to us with three headers:
 *   X-Telephony-Timestamp  epoch seconds when the provider sent the event
 *   X-Telephony-Event-Id   the provider's unique id for this event
 *   X-Telephony-Signature  "sha256=" + hex HMAC-SHA256 over "<timestamp>.<raw body>", keyed by the tenant secret
 *
 * Order of checks: headers present, tenant secret known, signature (constant time), then the replay guard
 * (timestamp window and (provider, tenant, event id) idempotency). The signature is checked before the replay
 * guard, so unsigned traffic cannot fill the guard's table. If the handler fails, the event id is forgotten so the
 * provider's retry is accepted. The event is not lost and is not processed twice on success.
 *
 * Legacy v1 does not authenticate event identity; v2 must be selected by trusted
 * provider configuration before live use. Never select the version from a request header.
 * Neither mode provides durable exactly-once effects; the canonical receipt owner must do that.
 *
 * Pure: no database, no clock except the injected one. Plivo keeps its own V2 verification in
 * server/engines/plivo/plivo-signature.ts; this adapter is for new providers.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ReplayGuard, ReplayRefusalReason } from '../../middleware/webhook-replay';

export const TELEPHONY_TIMESTAMP_HEADER = 'x-telephony-timestamp';
export const TELEPHONY_EVENT_ID_HEADER = 'x-telephony-event-id';
export const TELEPHONY_SIGNATURE_HEADER = 'x-telephony-signature';
const SIGNATURE_PREFIX = 'sha256=';
const V2_PREFIX = 'sha256-v2=';
const scopeId = /^[A-Za-z0-9._-]{1,128}$/;
const eventIdPattern = /^[A-Za-z0-9._:-]{1,256}$/;

export type TelephonyRefusal = 'missing_headers' | 'unknown_tenant' | 'bad_signature' | ReplayRefusalReason;

export interface TelephonyEventInput {
  /** Provider name, for example "voice-hosted". Part of the idempotency key. */
  provider: string;
  /** Tenant (company) the event is addressed to, taken from the route, never from the body. */
  tenantId: string;
  /** Request headers. Lower-case names are looked up. */
  headers: Record<string, string | string[] | undefined>;
  /** The exact raw request body the provider signed. */
  rawBody: string;
}

export interface TelephonyAdapterDeps {
  guard: ReplayGuard;
  /** Trusted provider configuration. Undefined retains legacy compatibility, not live release approval. */
  signatureVersion?: 'v1' | 'v2';
  /** Returns the signing secret for a tenant, or null when the tenant has none. Unknown tenants are refused. */
  secretFor: (tenantId: string) => string | null;
}

export type TelephonyVerdict =
  | { accepted: true; guardKey: { provider: string; eventId: string } }
  | { accepted: false; reason: TelephonyRefusal };

function header(headers: TelephonyEventInput['headers'], name: string): string | undefined {
  const raw = headers[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** Signature for a timestamp (epoch seconds) and raw body. Exported so providers and tests share one rule. */
export function signTelephonyEvent(secret: string, timestampSeconds: number, rawBody: string): string {
  return SIGNATURE_PREFIX + createHmac('sha256', secret).update(`${timestampSeconds}.${rawBody}`, 'utf8').digest('hex');
}

export interface TelephonySignatureScope {
  provider: string;
  tenantId: string;
  eventId: string;
}

function validV2Scope(scope: TelephonySignatureScope): boolean {
  return typeof scope.provider === 'string' && scopeId.test(scope.provider) &&
    typeof scope.tenantId === 'string' && scopeId.test(scope.tenantId) &&
    typeof scope.eventId === 'string' && eventIdPattern.test(scope.eventId);
}

function validV2Time(seconds: number): boolean {
  return Number.isSafeInteger(seconds) && seconds >= 0 && Number.isSafeInteger(seconds * 1000);
}

/** HMAC over UTF-8, byte-length-prefixed fields, in this exact order; no normalization. */
export function signTelephonyEventV2(secret: string, scope: TelephonySignatureScope, timestampSeconds: number, rawBody: string): string {
  if (!validV2Scope(scope) || !validV2Time(timestampSeconds) || typeof rawBody !== 'string') {
    throw new TypeError('invalid telephony signature scope');
  }
  const fields = ['supercharged.telephony.v2', scope.provider, scope.tenantId, scope.eventId, String(timestampSeconds), rawBody];
  const payload = fields.map(field => `${Buffer.byteLength(field, 'utf8')}:${field}`).join('');
  return V2_PREFIX + createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

function signatureMatches(expected: string, given: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(given, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Verifies one event. Accepted events are recorded in the replay guard. */
export function verifyTelephonyEvent(input: TelephonyEventInput, deps: TelephonyAdapterDeps): TelephonyVerdict {
  const version = deps.signatureVersion === undefined ? 'v1' : deps.signatureVersion;
  if (version !== 'v1' && version !== 'v2') return { accepted: false, reason: 'bad_signature' };
  if (version === 'v2' && [TELEPHONY_TIMESTAMP_HEADER, TELEPHONY_EVENT_ID_HEADER, TELEPHONY_SIGNATURE_HEADER].some(name => typeof input.headers[name] !== 'string')) {
    return { accepted: false, reason: 'missing_headers' };
  }
  const timestampRaw = header(input.headers, TELEPHONY_TIMESTAMP_HEADER);
  const eventId = header(input.headers, TELEPHONY_EVENT_ID_HEADER);
  const signature = header(input.headers, TELEPHONY_SIGNATURE_HEADER);
  if (!timestampRaw || !eventId || !signature) {
    return { accepted: false, reason: 'missing_headers' };
  }
  const timestampSeconds = Number(timestampRaw);
  if (!Number.isFinite(timestampSeconds)) {
    return { accepted: false, reason: 'missing_timestamp' };
  }

  const scope = { provider: input.provider, tenantId: input.tenantId, eventId };
  if (version === 'v2' && (!validV2Time(timestampSeconds) || String(timestampSeconds) !== timestampRaw || !validV2Scope(scope) || typeof input.rawBody !== 'string')) {
    return { accepted: false, reason: 'bad_signature' };
  }
  const secret = deps.secretFor(input.tenantId);
  if (!secret) {
    return { accepted: false, reason: 'unknown_tenant' };
  }
  const expected = version === 'v2'
    ? signTelephonyEventV2(secret, scope, timestampSeconds, input.rawBody)
    : signTelephonyEvent(secret, timestampSeconds, input.rawBody);
  if (!signatureMatches(expected, signature)) {
    return { accepted: false, reason: 'bad_signature' };
  }

  // Idempotency key is scoped to the tenant, so the same provider id in two tenants does not collide.
  const scopedProvider = `${input.provider}:${input.tenantId}`;
  const replay = deps.guard.check({ provider: scopedProvider, eventId, timestampMs: timestampSeconds * 1000 });
  if (!replay.accepted) {
    return { accepted: false, reason: replay.reason };
  }
  return { accepted: true, guardKey: { provider: scopedProvider, eventId } };
}

/**
 * Verifies, then runs the handler once. If the handler throws, the event is forgotten (so a retry is accepted)
 * and the error is rethrown for the caller to answer with a 5xx.
 */
export async function processTelephonyEvent<T>(
  input: TelephonyEventInput,
  deps: TelephonyAdapterDeps,
  handle: () => Promise<T>,
): Promise<{ accepted: true; result: T } | { accepted: false; reason: TelephonyRefusal }> {
  const verdict = verifyTelephonyEvent(input, deps);
  if (verdict.accepted === false) {
    return { accepted: false, reason: verdict.reason };
  }
  try {
    const result = await handle();
    return { accepted: true, result };
  } catch (err) {
    deps.guard.forget(verdict.guardKey);
    throw err;
  }
}
