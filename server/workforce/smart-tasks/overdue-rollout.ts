/** Explicit, default-off operator rollout for one safe internal review task (overdue by default).
 * This is not a subscription entitlement system or general agent permission.
 * Both activation and every scheduled effect use the same live gate. */
import { withTenant, type TenantPool } from '../../infrastructure/database/tenant-context.ts';
import type { TenantOverdueRunnerDeps } from './tenant-overdue-runner.ts';
import { OVERDUE_REVIEW_SPEC, type ReviewTaskSpec } from './review-task-spec.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Env = Record<string,string|undefined>;

export function createOverdueRollout(env: Env = process.env, spec: ReviewTaskSpec = OVERDUE_REVIEW_SPEC) {
  const ACTIONS = new Set<string>([spec.readAction,'staff_tasks.create']);
  function allowed(): Set<string> {
    if (env[spec.rolloutEnv.enabled] !== 'true') return new Set();
    const raw = env[spec.rolloutEnv.companies];
    if (!raw || raw.length > 37000) return new Set();
    const ids = raw.split(',').map(value=>value.trim());
    if (ids.length > 1000 || !ids.every(id=>UUID.test(id)) || new Set(ids).size !== ids.length) return new Set();
    return new Set(ids);
  }
  const authorize: TenantOverdueRunnerDeps['authorize'] = async input =>
    allowed().has(input.companyId) && typeof input.ownerUserId === 'string' && input.ownerUserId.length > 0 &&
    (input.action === undefined || ACTIONS.has(input.action));
  return {enabled:()=>allowed().size>0,authorize};
}

/** A unique existing business calendar timezone is required. Do not guess
 * UTC or accept a client-supplied zone when multiple calendars disagree. */
export function createOverdueTimezoneResolver(pool:TenantPool) {
  return (companyId:string):Promise<string> => withTenant(pool,companyId,async client=>{
    const result=await client.query<{timezone:unknown}>(
      'SELECT DISTINCT timezone FROM public.chatbot_booking_calendars WHERE company_id=$1 ORDER BY timezone LIMIT 2',[companyId]);
    const zone=result.rows[0]?.timezone;
    if(result.rows.length!==1||typeof zone!=='string'||!zone||zone.length>64)throw Error('overdue_timezone_unavailable');
    new Intl.DateTimeFormat('en',{timeZone:zone});
    return zone;
  },{appRole:'desk_app'});
}
