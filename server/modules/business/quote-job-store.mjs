// Original target implementation. The caller MUST authorize the current
// company member and run this on a pinned withTenant transaction. Do not
// catch a failure inside that transaction: quote link and job must commit together.
import {validateQuoteTotals} from './quote-lifecycle.mjs';
import {approvedQuoteScope} from './approved-quote-scope.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=v=>typeof v==='string'&&UUID.test(v);
export async function createJobFromApprovedQuote(client,companyId,quoteId,title) {
 if(!validId(companyId)||!validId(quoteId)||typeof title!=='string'||!title.trim()||title.trim().length>200) throw new TypeError('Invalid job request');
 const q=(await client.query('SELECT id,client_id,property_id,work_order_id,status,subtotal_cents,tax_cents,total_cents,currency,service_id,service_name,service_version,duration_minutes,multiline_snapshot FROM estimates WHERE company_id=$1 AND id=$2 FOR UPDATE',[companyId,quoteId])).rows[0];
 if(!q) return null;
 if(q.status!=='approved') throw new Error('Quote must be approved');
 // Use the same bounded integer totals contract as quote approval, including replay.
 try {validateQuoteTotals({subtotalCents:q.subtotal_cents,taxCents:q.tax_cents,totalCents:q.total_cents});}
 catch {throw Error('Quote requires verified totals and currency');}
 if(typeof q.currency!=='string'||!/^[A-Z]{3}$/.test(q.currency)) throw Error('Quote requires verified totals and currency');
 if(q.work_order_id) {
  // Recover the original job only when the immutable commercial evidence still
  // matches. Do not reprice, require draft status, or silently repair legacy rows.
  const existing=(await client.query('SELECT id FROM work_orders WHERE company_id=$1 AND id=$2 AND client_id=$3 AND property_id IS NOT DISTINCT FROM $4::uuid AND total_cents=$5 AND currency=$6 FOR SHARE',[companyId,q.work_order_id,q.client_id,q.property_id,q.total_cents,q.currency])).rows[0];
  if(!existing||existing.id!==q.work_order_id)throw Error('Quote requires verified totals and currency');
  return {id:existing.id,created:false};
 }
 // Only a new job receives the original approved scope; retries never overwrite field edits.
 const scope=approvedQuoteScope(q);
 const j=(await client.query("INSERT INTO work_orders(company_id,client_id,property_id,title,status,total_cents,currency,scope) VALUES($1,$2,$3,$4,'draft',$5,$6,$7) RETURNING id",[companyId,q.client_id,q.property_id,title.trim(),q.total_cents,q.currency,scope])).rows[0];
 if(!j?.id) throw new Error('Job creation failed');
 const linked=await client.query("UPDATE estimates SET work_order_id=$3,updated_at=now() WHERE company_id=$1 AND id=$2 AND work_order_id IS NULL AND status='approved' RETURNING id",[companyId,quoteId,j.id]);
 if(linked.rows.length!==1) throw new Error('Quote link failed');
 return {id:j.id,created:true};
}
