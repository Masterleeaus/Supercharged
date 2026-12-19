import {requireIds,page,cleanText,cents,dateOnly,billStatuses} from './validation.mjs';
import {one,audit,conflict,resultPage,same} from './repository-common.mjs';
import {billReview} from './bill-reconciliation.mjs';
const columns='id,company_id AS "companyId",purchase_order_id AS "purchaseOrderId",supplier_name AS "supplierName",bill_number AS "billNumber",amount_cents AS "amountCents",due_date::text AS "dueDate",status';
const orderColumns='id,company_id AS "companyId",supplier_name AS "supplierName",total_cents AS "totalCents",status';
export async function listSupplierBills(client,companyId,input={}){
 requireIds(companyId);const {search,limit,offset}=page(input);
 const out=resultPage((await client.query('SELECT '+columns+' FROM public.supplier_bills WHERE company_id=$1 AND (strpos(lower(supplier_name),lower($2))>0 OR strpos(lower(coalesce(bill_number,\'\')),lower($2))>0) ORDER BY received_at DESC,id LIMIT $3 OFFSET $4',[companyId,search,limit+1,offset])).rows,companyId,input);
 const rows=[];for(const bill of out.rows){
  if(!billStatuses.includes(bill.status))throw Error('Invalid bill status');
  const order=bill.purchaseOrderId?await one(client,'SELECT '+orderColumns+' FROM public.purchase_orders WHERE company_id=$1 AND id=$2',[companyId,bill.purchaseOrderId],companyId):null;
  rows.push({...bill,review:billReview(bill,order)});
 }return {...out,rows};
}
export async function recordSupplierBill(client,companyId,actorId,input){
 requireIds(companyId,input.id);
 const expected={supplierName:cleanText(input.supplierName,200),billNumber:cleanText(input.billNumber,100),amountCents:cents(input.amountCents),dueDate:dateOnly(input.dueDate),purchaseOrderId:input.purchaseOrderId??null,status:'received'};
 if(expected.purchaseOrderId!==null){
  requireIds(expected.purchaseOrderId);
  const order=await one(client,'SELECT '+orderColumns+' FROM public.purchase_orders WHERE company_id=$1 AND id=$2 FOR SHARE',[companyId,expected.purchaseOrderId],companyId);
  if(!order||order.supplierName.trim().toLowerCase()!==expected.supplierName.toLowerCase()||order.status==='cancelled')conflict();
 }
 // Serialize native manual receipt references. No provider receipt or payment is asserted.
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([companyId,'supplier_bill',expected.supplierName.toLowerCase(),expected.billNumber.toLowerCase()])]);
 const duplicate=(await client.query('SELECT '+columns+' FROM public.supplier_bills WHERE company_id=$1 AND lower(btrim(supplier_name))=lower($2) AND lower(btrim(bill_number))=lower($3) ORDER BY id LIMIT 2',[companyId,expected.supplierName,expected.billNumber])).rows;
 if(duplicate.length){if(duplicate.length!==1||duplicate[0].companyId!==companyId||duplicate[0].id!==input.id||!same(duplicate[0],expected))conflict();return duplicate[0];}
 const row=await one(client,"INSERT INTO public.supplier_bills(company_id,id,purchase_order_id,supplier_name,bill_number,amount_cents,due_date,status) VALUES($1,$2,$3,$4,$5,$6,$7,'received') ON CONFLICT(id) DO NOTHING RETURNING "+columns,[companyId,input.id,expected.purchaseOrderId,expected.supplierName,expected.billNumber,expected.amountCents,expected.dueDate],companyId);
 if(!row)conflict();await audit(client,companyId,actorId,'supplier_bill.record',row.id);return row;
}
