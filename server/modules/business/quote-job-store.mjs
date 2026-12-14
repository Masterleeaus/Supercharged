// Original target implementation. The caller MUST authorize the current
// company member and run this on a pinned withTenant transaction. Do not
// catch a failure inside that transaction: quote link and job must commit together.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=v=>typeof v==='string'&&UUID.test(v);
export async function createJobFromApprovedQuote(client,companyId,quoteId,title) {
 if(!validId(companyId)||!validId(quoteId)||typeof title!=='string'||!title.trim()||title.trim().length>200) throw new TypeError('Invalid job request');
 const q=(await client.query('SELECT id,client_id,property_id,work_order_id,status,subtotal_cents,tax_cents,total_cents,currency FROM estimates WHERE company_id=$1 AND id=$2 FOR UPDATE',[companyId,quoteId])).rows[0];
 if(!q) return null;
 if(q.status!=='approved') throw new Error('Quote must be approved');
 if(q.work_order_id) return {id:q.work_order_id,created:false};
 if(!/^[A-Z]{3}$/.test(q.currency??'')||![q.subtotal_cents,q.tax_cents,q.total_cents].every(n=>Number.isSafeInteger(n)&&n>=0)||q.subtotal_cents+q.tax_cents!==q.total_cents) throw new Error('Quote requires verified totals and currency');
 const j=(await client.query("INSERT INTO work_orders(company_id,client_id,property_id,title,status,total_cents,currency) VALUES($1,$2,$3,$4,'draft',$5,$6) RETURNING id",[companyId,q.client_id,q.property_id,title.trim(),q.total_cents,q.currency])).rows[0];
 if(!j?.id) throw new Error('Job creation failed');
 const linked=await client.query("UPDATE estimates SET work_order_id=$3,updated_at=now() WHERE company_id=$1 AND id=$2 AND work_order_id IS NULL AND status='approved' RETURNING id",[companyId,quoteId,j.id]);
 if(linked.rows.length!==1) throw new Error('Quote link failed');
 return {id:j.id,created:true};
}
