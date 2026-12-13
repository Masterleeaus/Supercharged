/** Central access check (Central #194): GET {CENTRAL_API_BASE_URL}/v1/access/check.
 * Asks Central whether this person may open a Supercharged session in this company right now.
 * Central checks the identity, the organisation, membership, entitlement, role actions, feature
 * grants and its own verified local-account link. The bearer is the user's access token for
 * TITAN_DESK_AUDIENCE, taken from the sign-in token exchange; it is used once and never stored.
 * Any answer other than an explicit allow fails closed. Nothing is logged.
 */
import {CENTRAL_APPLICATION_ID} from './config.ts';
import {isCompanyId} from '../database/tenant-context.ts';

export type AccessDecision = {allowed: true; role: string | null} | {allowed: false; reason: string};
export type AccessFetch = (url: string, init: {method: string; headers: Record<string, string>; redirect: 'error'; signal: AbortSignal}) =>
 Promise<{ok: boolean; status: number; json(): Promise<unknown>}>;

export const ACCESS_ACTION = 'session:open';
const REASON = /^[a-z_]{1,64}$/;

export function accessCheckUrl(apiBaseUrl: string, companyId: string): string {
 const base = apiBaseUrl.endsWith('/') ? apiBaseUrl : `${apiBaseUrl}/`;
 const url = new URL('v1/access/check', base);
 // Central accepts exactly these three parameters, each once.
 url.search = new URLSearchParams({organisation_id: companyId, application: CENTRAL_APPLICATION_ID, action: ACCESS_ACTION}).toString();
 return url.href;
}

export function createCentralAccessCheck({apiBaseUrl, fetchImpl = fetch as unknown as AccessFetch, timeoutMs = 5000}: {
 apiBaseUrl: string;
 fetchImpl?: AccessFetch;
 timeoutMs?: number;
}) {
 if (typeof apiBaseUrl !== 'string' || !apiBaseUrl.startsWith('https://')) throw new TypeError('central-access: https API base URL required');
 return async function checkAccess(companyId: string, accessToken: string): Promise<AccessDecision> {
  if (!isCompanyId(companyId) || typeof accessToken !== 'string' || accessToken === '' || /\s/.test(accessToken))
   return {allowed: false, reason: 'bad_request'};
  let res: Awaited<ReturnType<AccessFetch>>;
  try {
   res = await fetchImpl(accessCheckUrl(apiBaseUrl, companyId), {
    method: 'GET',
    headers: {authorization: `Bearer ${accessToken}`, accept: 'application/json'},
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
   });
  } catch {
   return {allowed: false, reason: 'central_unavailable'};
  }
  let body: Record<string, unknown> = {};
  try {
   const parsed = await res.json();
   if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>;
  } catch {
   body = {};
  }
  if (res.status === 200 && body.allowed === true)
   return {allowed: true, role: typeof body.role === 'string' ? body.role : null};
  if (res.status === 403) return {allowed: false, reason: typeof body.reason === 'string' && REASON.test(body.reason) ? body.reason : 'denied'};
  if (res.status === 401) return {allowed: false, reason: 'unauthenticated'};
  return {allowed: false, reason: 'central_unavailable'};
 };
}
