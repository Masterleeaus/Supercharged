/** Draft read adapter for the proposed evidence migration. No direct writes or grant authority. */
import {withTenant,type TenantPool} from '../../infrastructure/database/tenant-context.ts';
import type {AutonomyScope,EvidenceRecord,SupervisionEpoch} from './earned-autonomy.ts';
const QUERY=`SELECT o.output_id,o.output_version,o.observed_at,o.final,o.supervised,o.supervision_epoch_id,o.producer_id,o.source_receipt_id,v.verdict,v.verifier_role,v.verifier_id,v.verified_at
 FROM public.autonomy_output_evidence o
 LEFT JOIN LATERAL (
  SELECT verdict,verifier_role,verifier_id,verified_at FROM public.autonomy_output_verifications v
  WHERE v.company_id=o.company_id AND v.domain=o.domain AND v.action=o.action AND v.risk=o.risk
    AND v.policy_revision=o.policy_revision AND v.output_id=o.output_id
  ORDER BY revision DESC LIMIT 1
 ) v ON true
 WHERE o.company_id=$1::uuid AND o.domain=$2 AND o.action=$3 AND o.risk=$4 AND o.policy_revision=$5
 ORDER BY o.output_id LIMIT 10001`;
type EvidenceRow={output_id:string;output_version:string;observed_at:Date|string;final:boolean;supervised:boolean;
 supervision_epoch_id:string|null;producer_id:string|null;source_receipt_id:string|null;verifier_id:string|null;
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
    final:row.final,supervised:row.supervised,
    ...(row.supervision_epoch_id===null?{}:{supervisionEpochId:row.supervision_epoch_id}),
    ...(row.producer_id===null?{}:{producerId:row.producer_id}),
    ...(row.source_receipt_id===null?{}:{sourceReceiptId:row.source_receipt_id}),
    ...(row.verifier_id===null?{}:{verifierId:row.verifier_id})}));
  },{appRole:'desk_app'});
 };
}


// Draft read-only port; no writer or grant authority. Absent active epoch fails closed.
export function createAutonomySupervisionReader(pool:TenantPool){
 return async function supervision(scope:AutonomyScope):Promise<SupervisionEpoch|null>{
  return withTenant(pool,scope.companyId,async client=>{
   const {rows}=await client.query<{epoch_id:string;status:'active';started_at:Date|string;observed_through:Date|string}>(
    `SELECT epoch_id,status,started_at,observed_through FROM public.autonomy_supervision_epochs
      WHERE company_id=$1::uuid AND domain=$2 AND action=$3 AND risk=$4 AND policy_revision=$5 AND status='active' LIMIT 2`,
    [scope.companyId,scope.domain,scope.action,scope.risk,scope.policyRevision]);
   if(rows.length!==1)return null;
   const row=rows[0];
   return {scope:{...scope},id:row.epoch_id,status:row.status,startedAt:iso(row.started_at),observedThrough:iso(row.observed_through)};
  },{appRole:'desk_app'});
 };
}
