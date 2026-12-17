/** Explicit per-pairing authorization for paid Front Desk commands.
 * All reads/writes use the canonical tenant transaction, never a supplied company
 * from the WordPress request. Re-pairing changes paired_at, invalidating the grant.
 */
import type { SitePrincipal, PaidCommand } from './paid-command.ts';
import type { InTenant } from './store-pg.ts';

export type PaidSiteGrant = {assistant: boolean; team: boolean};
const NONE: PaidSiteGrant = {assistant:false,team:false};
export function readGrantInput(value:unknown):PaidSiteGrant|null {
 if(!value || typeof value!=='object' || Array.isArray(value) || Object.getPrototypeOf(value)!==Object.prototype) return null;
 const input=value as Record<string,unknown>;
 if(Object.keys(input).length!==2 || typeof input.assistant!=='boolean' || typeof input.team!=='boolean') return null;
 return {assistant:input.assistant,team:input.team};
}
export function createPaidSiteGrantStore(inTenant:InTenant) {
 const fields=`(paid_grant_paired_at IS NOT NULL AND paid_grant_paired_at=paired_at AND paid_assistant_allowed) AS assistant,
 (paid_grant_paired_at IS NOT NULL AND paid_grant_paired_at=paired_at AND paid_team_allowed) AS team`;
 const result=(rows:unknown[]):PaidSiteGrant|null=>{
  if(rows.length!==1) return null;
  const row=rows[0] as Record<string,unknown>;
  return {assistant:row.assistant===true,team:row.team===true};
 };
 return {
  async get(companyId:string,connectionId:string):Promise<PaidSiteGrant|null> {
   return inTenant(companyId,async db=>result((await db.query(
    `SELECT ${fields} FROM public.tzfd_site_connections WHERE company_id=$1::uuid AND id=$2::uuid AND status='active' AND paired_at IS NOT NULL`,
    [companyId,connectionId])).rows));
  },
  async set(companyId:string,connectionId:string,actorId:string,grant:PaidSiteGrant):Promise<PaidSiteGrant|null> {
   if(typeof actorId!=='string' || !actorId.trim() || actorId.length>255 || !readGrantInput(grant)) return null;
   return inTenant(companyId,async db=>result((await db.query(
    `UPDATE public.tzfd_site_connections SET paid_assistant_allowed=$3,paid_team_allowed=$4,
     paid_grant_paired_at=paired_at,paid_grant_updated_at=clock_timestamp(),paid_grant_updated_by=$5
     WHERE company_id=$1::uuid AND id=$2::uuid AND status='active' AND paired_at IS NOT NULL
     RETURNING ${fields}`,[companyId,connectionId,grant.assistant,grant.team,actorId])).rows));
  },
  async allows(principal:SitePrincipal,command:PaidCommand):Promise<boolean> {
   if(principal.kind!=='front_desk_site') return false;
   try {
    const grant=await inTenant(principal.companyId,async db=>result((await db.query(
     `SELECT ${fields} FROM public.tzfd_site_connections WHERE company_id=$1::uuid AND id=$2::uuid
      AND site_id=$3 AND status='active' AND paired_at IS NOT NULL`,
     [principal.companyId,principal.connectionId,principal.siteId])).rows)) ?? NONE;
    return command.kind==='assistant.draft' ? grant.assistant : grant.team;
   } catch { return false; }
  },
 };
}
