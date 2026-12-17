/** Explicit per-pairing authorization for paid Front Desk commands.
 * All reads/writes use the canonical tenant transaction, never a supplied company
 * from the WordPress request. Re-pairing changes paired_at, invalidating the grant.
 */
import type { SitePrincipal, PaidCommand } from './paid-command.ts';
import type { InTenant } from './store-pg.ts';

export type PaidSiteGrant = {assistant: boolean; team: boolean};
export type PaidSiteGrantView = PaidSiteGrant & {revision:string;pairedAt:string};
export type PaidSiteGrantChange = PaidSiteGrant & {revision:string};
const REVISION=/^-?\d{1,16}(?:\.\d{1,6})?:(?:none|-?\d{1,16}(?:\.\d{1,6})?)$/;
export function readGrantInput(value:unknown):PaidSiteGrantChange|null {
 if(!value || typeof value!=='object' || Array.isArray(value) || Object.getPrototypeOf(value)!==Object.prototype) return null;
 const input=value as Record<string,unknown>;
 if(Object.keys(input).length!==3 || typeof input.assistant!=='boolean' || typeof input.team!=='boolean' ||
    typeof input.revision!=='string' || !REVISION.test(input.revision)) return null;
 return {assistant:input.assistant,team:input.team,revision:input.revision};
}
export function createPaidSiteGrantStore(inTenant:InTenant) {
 // Exact database timestamps, not rounded JS dates; the revision binds both pairing and last grant write.
 const revision=`(extract(epoch from paired_at)::text || ':' || COALESCE(extract(epoch from paid_grant_updated_at)::text,'none'))`;
 const fields=`(paid_grant_paired_at IS NOT NULL AND paid_grant_paired_at=paired_at AND paid_assistant_allowed) AS assistant,
 (paid_grant_paired_at IS NOT NULL AND paid_grant_paired_at=paired_at AND paid_team_allowed) AS team, ${revision} AS revision, paired_at AS "pairedAt"`;
 const result=(rows:unknown[]):PaidSiteGrantView|null=>{
  if(rows.length!==1) return null;
  const row=rows[0] as Record<string,unknown>;
  if(typeof row.revision!=='string'||!REVISION.test(row.revision)||!(row.pairedAt instanceof Date)||!Number.isFinite(row.pairedAt.getTime()))return null;
  return {assistant:row.assistant===true,team:row.team===true,revision:row.revision,pairedAt:row.pairedAt.toISOString()};
 };
 return {
  async get(companyId:string,connectionId:string):Promise<PaidSiteGrantView|null> {
   return inTenant(companyId,async db=>result((await db.query(
    `SELECT ${fields} FROM public.tzfd_site_connections WHERE company_id=$1::uuid AND id=$2::uuid AND status='active' AND paired_at IS NOT NULL`,
    [companyId,connectionId])).rows));
  },
  async set(companyId:string,connectionId:string,actorId:string,grant:PaidSiteGrantChange):Promise<PaidSiteGrantView|null> {
   if(typeof actorId!=='string' || !actorId.trim() || actorId.length>255 || !readGrantInput(grant)) return null;
   return inTenant(companyId,async db=>result((await db.query(
    `UPDATE public.tzfd_site_connections SET paid_assistant_allowed=$3,paid_team_allowed=$4,
     paid_grant_paired_at=paired_at,paid_grant_updated_at=GREATEST(clock_timestamp(),paid_grant_updated_at+interval '1 microsecond'),paid_grant_updated_by=$5
     WHERE company_id=$1::uuid AND id=$2::uuid AND status='active' AND paired_at IS NOT NULL
     AND ${revision}=$6
     RETURNING ${fields}`,[companyId,connectionId,grant.assistant,grant.team,actorId,grant.revision])).rows));
  },
  async allows(principal:SitePrincipal,command:PaidCommand):Promise<boolean> {
   if(principal.kind!=='front_desk_site') return false;
   try {
    const grant=await inTenant(principal.companyId,async db=>result((await db.query(
     `SELECT ${fields} FROM public.tzfd_site_connections WHERE company_id=$1::uuid AND id=$2::uuid
      AND site_id=$3 AND status='active' AND paired_at IS NOT NULL`,
     [principal.companyId,principal.connectionId,principal.siteId])).rows));
    return !!grant && (command.kind==='assistant.draft' ? grant.assistant : grant.team);
   } catch { return false; }
  },
 };
}
