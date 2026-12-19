import {requireIds,page,cleanText,stamp,purchaseStatuses} from './validation.mjs';
import {one,audit,conflict,resultPage,same} from './repository-common.mjs';
const columns='id,company_id AS "companyId",supplier_name AS "supplierName",status,total_cents AS "totalCents",notes,updated_at::text AS revision';
export async function listPurchaseOrders(client,companyId,input={}){
 requireIds(companyId);const {search,limit,offset}=page(input);
 const out=resultPage((await client.query('SELECT '+columns+' FROM public.purchase_orders WHERE company_id=$1 AND strpos(lower(supplier_name),lower($2))>0 ORDER BY updated_at DESC,id LIMIT $3 OFFSET $4',[companyId,search,limit+1,offset])).rows,companyId,input);
 for(const row of out.rows)if(!purchaseStatuses.includes(row.status))throw Error('Invalid purchase order');
 return out;
}
export async function createPurchaseDraft(client,companyId,actorId,input){
 requireIds(companyId,input.id);
 const expected={supplierName:cleanText(input.supplierName,200),notes:cleanText(input.notes,1000,true),status:'draft',totalCents:0};
 const row=await one(client,"INSERT INTO public.purchase_orders(company_id,id,supplier_name,notes,status,total_cents) VALUES($1,$2,$3,$4,'draft',0) ON CONFLICT(id) DO NOTHING RETURNING "+columns,[companyId,input.id,expected.supplierName,expected.notes],companyId);
 if(row){await audit(client,companyId,actorId,'purchase_order.draft',row.id);return row;}
 const prior=await one(client,'SELECT '+columns+' FROM public.purchase_orders WHERE company_id=$1 AND id=$2',[companyId,input.id],companyId);
 if(!prior||!same(prior,expected))conflict();return prior;
}
export async function cancelPurchaseDraft(client,companyId,actorId,input){
 requireIds(companyId,input.id);
 const row=await one(client,"UPDATE public.purchase_orders SET status='cancelled',updated_at=clock_timestamp() WHERE company_id=$1 AND id=$2 AND status='draft' AND updated_at=$3::timestamptz RETURNING "+columns,[companyId,input.id,stamp(input.revision)],companyId);
 if(!row)conflict();await audit(client,companyId,actorId,'purchase_order.cancel_draft',row.id);return row;
}
