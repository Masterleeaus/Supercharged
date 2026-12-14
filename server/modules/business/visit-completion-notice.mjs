// Q15 candidate only. Caller establishes live actor/company authorization and
// a withTenant transaction; runner owns durable dedupe and manager delivery.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=value=>typeof value==='string'&&UUID.test(value);
export async function inspectVisitCompletionNotice(client,companyId,jobId,visitId){
 if(![companyId,jobId,visitId].every(validId))throw TypeError('Invalid record identity');
 companyId=companyId.toLowerCase();jobId=jobId.toLowerCase();visitId=visitId.toLowerCase();
 const result=await client.query(`SELECT v.id,v.company_id AS "companyId",v.work_order_id AS "workOrderId",v.status,v.completed_at AS "completedAt",now() AS "transactionTime",
 (COALESCE(btrim(v.tech_notes), '') <> '' OR EXISTS (SELECT 1 FROM public.job_signoffs s WHERE s.company_id=v.company_id AND s.visit_id=v.id AND COALESCE(btrim(s.signer_name), '') <> '')) AS "evidencePresent"
 FROM public.visits v JOIN public.work_orders j ON j.company_id=v.company_id AND j.id=v.work_order_id
 WHERE v.company_id=$1 AND v.work_order_id=$2 AND v.id=$3 AND v.status='completed'
 AND v.company_id = nullif(current_setting('app.company_id', true), '')::uuid`,[companyId,jobId,visitId]);
 if(result.rows.length===0)return null;
 if(result.rows.length!==1)throw Error('Invalid visit snapshot');
 const row=result.rows[0];
 if(row.companyId!==companyId||row.workOrderId!==jobId||row.id!==visitId||row.status!=='completed'||typeof row.evidencePresent!=='boolean')throw Error('Invalid visit snapshot');
 if(!(row.completedAt instanceof Date)||!(row.transactionTime instanceof Date)||!Number.isFinite(row.completedAt.getTime())||!Number.isFinite(row.transactionTime.getTime())||row.completedAt>row.transactionTime)throw Error('Invalid visit completion time');
 return Object.freeze({kind:'visit.completed.internal',companyId,jobId,visitId,completedAt:row.completedAt.toISOString(),evidencePresent:row.evidencePresent,effectKey:`visit.completed.internal:${companyId}:${visitId}`});
}
