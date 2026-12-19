/** Draft read adapter for the proposed evidence migration. No direct writes or grant authority. */
import {withTenant,type TenantPool} from '../../infrastructure/database/tenant-context.ts';
import type {AutonomyScope,EvidenceRecord} from './earned-autonomy.ts';
const QUERY=`SELECT o.output_id,o.output_version,o.observed_at,o.final,o.supervised,v.verdict,v.verifier_role,v.verified_at
 FROM public.autonomy_output_evidence o
 LEFT JOIN LATERAL (
  SELECT verdict,verifier_role,verified_at FROM public.autonomy_output_verifications v
  WHERE v.company_id=o.company_id AND v.domain=o.domain AND v.action=o.action AND v.risk=o.risk
    AND v.policy_revision=o.policy_revision AND v.output_id=o.output_id
  ORDER BY revision DESC LIMIT 1
 ) v ON true
 WHERE o.company_id=$1::uuid AND o.domain=$2 AND o.action=$3 AND o.risk=$4 AND o.policy_revision=$5
 ORDER BY o.output_id LIMIT 10001`;
type EvidenceRow={output_id:string;output_version:string;observed_at:Date|string;final:boolean;supervised:boolean;
 verdict:EvidenceRecord['verdict']|null;verifier_role:'owner'|'admin'|null;verified_at:Date|string|null};
const iso=(v:Date|string)=>new Date(v).toISOString();
export function createAutonomyEvidenceReader(pool:TenantPool){
 return async function evidence(scope:AutonomyScope):Promise<readonly EvidenceRecord[]>{
  return withTenant(pool,scope.companyId,async client=>{
   const {rows}=await client.query<EvidenceRow>(QUERY,[scope.companyId,scope.domain,scope.action,scope.risk,scope.policyRevision]);
   // Never silently truncate evidence, which could conceal errors/revocations.
   if(rows.length>10000)throw new Error('Autonomy evidence requires bounded aggregate review');
   return rows.map(row=>({scope:{...scope},outputId:row.output_id,outputVersion:row.output_version,observedAt:iso(row.observed_at),
    verifiedAt:row.verified_at===null?null:iso(row.verified_at),verdict:row.verdict??'unconfirmed',
    verifier:row.verifier_role==='owner'?'owner':row.verifier_role==='admin'?'authorized_staff':null,
    final:row.final,supervised:row.supervised}));
  },{appRole:'desk_app'});
 };
}
