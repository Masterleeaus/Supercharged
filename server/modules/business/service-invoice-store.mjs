// Service invoice repository; call only from an authorized withTenant transaction.
// All paths lock quote/invoice before writes; never catch SQL failures inside the transaction.
import { planInvoiceAction, planPayment } from './invoice-lifecycle.mjs';
import {unchangedBusinessRow} from './business-mutation-result.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function ids(...values) { if(values.some(v=>typeof v!=='string'||!UUID.test(v))) throw TypeError('Invalid record identity'); }
const columns='id,company_id AS "companyId",quote_id AS "quoteId",work_order_id AS "workOrderId",client_id AS "clientId",currency,subtotal_cents AS "subtotalCents",tax_cents AS "taxCents",total_cents AS "totalCents",paid_cents AS "paidCents",status,due_at AS "dueAt",issued_at AS "issuedAt",paid_at AS "paidAt"';
async function lockInvoice(client,companyId,invoiceId) {
 const r=await client.query('SELECT '+columns+',now() AS "transactionTime" FROM service_invoices WHERE company_id=$1 AND id=$2 FOR UPDATE',[companyId,invoiceId]);
 return r.rows[0]??null;
}
// Shared eligibility read for both the approval preview and canonical creation.
// The caller must establish tenant/actor authorization and an open transaction.
// Lock ordering is unchanged: quote, existing invoice lookup, then job.
async function loadInvoicePreparation(client,companyId,quoteId) {
 ids(companyId,quoteId);
 const q=(await client.query('SELECT id,client_id,work_order_id,status,currency,subtotal_cents,tax_cents,total_cents FROM estimates WHERE company_id=$1 AND id=$2 FOR UPDATE',[companyId,quoteId])).rows[0];
 if(!q) return {status:'unavailable'};
 const existing=(await client.query('SELECT '+columns+' FROM service_invoices WHERE company_id=$1 AND quote_id=$2',[companyId,quoteId])).rows[0];
 if(existing) return {status:'existing',invoice:existing};
 if(q.status!=='approved'||!q.work_order_id) return {status:'blocked',reason:'approved_quote_required'};
 const j=(await client.query('SELECT status,client_id,currency,total_cents FROM work_orders WHERE company_id=$1 AND id=$2 FOR UPDATE',[companyId,q.work_order_id])).rows[0];
 if(!j||j.status!=='completed'||j.client_id!==q.client_id||j.currency!==q.currency||j.total_cents!==q.total_cents) return {status:'blocked',reason:'completed_matching_job_required'};
 return {status:'approval_required',quote:q};
}

// V11: no invoice creation or approval grant. The action runner must recheck
// authority and call createServiceInvoice after approval in its own transaction.
export async function inspectServiceInvoicePreparation(client,companyId,quoteId) {
 const result=await loadInvoicePreparation(client,companyId,quoteId);
 if(result.status==='existing') return Object.freeze({status:'existing',invoiceId:result.invoice.id});
 if(result.status==='blocked') return Object.freeze({status:'blocked',reason:result.reason});
 return Object.freeze({status:result.status});
}

export async function createServiceInvoice(client,companyId,quoteId,dueAt=null) {
 ids(companyId,quoteId);
 if(dueAt!==null&&(!(dueAt instanceof Date)||!Number.isFinite(dueAt.getTime()))) throw TypeError('Invalid due date');
 const result=await loadInvoicePreparation(client,companyId,quoteId);
 if(result.status==='unavailable') return null;
 if(result.status==='existing') return {created:false,invoice:result.invoice};
 if(result.status==='blocked') throw Error(result.reason==='approved_quote_required'?'Approved quote and linked job required':'Completed matching job required');
 const q=result.quote;
 const row=(await client.query('INSERT INTO service_invoices(company_id,quote_id,work_order_id,client_id,currency,subtotal_cents,tax_cents,total_cents,due_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING '+columns,[companyId,quoteId,q.work_order_id,q.client_id,q.currency,q.subtotal_cents,q.tax_cents,q.total_cents,dueAt])).rows[0];
 if(!row) throw Error('Invoice creation failed');
 return {created:true,invoice:row};
}
export async function changeServiceInvoice(client,companyId,invoiceId,action) {
 ids(companyId,invoiceId);
 const invoice=await lockInvoice(client,companyId,invoiceId);
 if(!invoice) return null;
 const plan=planInvoiceAction(companyId,invoice,action,invoice.transactionTime);
 if(!plan) {const {transactionTime,...row}=invoice;return unchangedBusinessRow(row);}
 // Set timestamps only on issuance, using the database clock at full precision.
 const row=(await client.query("UPDATE service_invoices SET status=$3,issued_at=CASE WHEN $4='issue' THEN now() ELSE issued_at END,paid_at=CASE WHEN $4='issue' AND $3='paid' THEN now() ELSE paid_at END,updated_at=now() WHERE company_id=$1 AND id=$2 RETURNING "+columns,[companyId,invoiceId,plan.status,action])).rows[0];
 if(!row) throw Error('Invoice update failed');
 return row;
}
export async function recordServicePayment(client,companyId,invoiceId,payment) {
 ids(companyId,invoiceId);
 const invoice=await lockInvoice(client,companyId,invoiceId);
 if(!invoice) return null;
 const existing=(await client.query('SELECT id,company_id AS "companyId",invoice_id AS "invoiceId",amount_cents AS "amountCents",currency,method,idempotency_key AS "idempotencyKey" FROM service_invoice_payments WHERE company_id=$1 AND invoice_id=$2 AND idempotency_key=$3',[companyId,invoiceId,payment?.idempotencyKey??null])).rows[0]??null;
 const plan=planPayment(companyId,invoice,payment,existing,invoice.transactionTime);
 if(plan.action==='existing') return {created:false,paymentId:plan.paymentId};
 // The database trigger is the only balance writer. Receipt and balance commit together.
 const receipt=(await client.query('INSERT INTO service_invoice_payments(company_id,invoice_id,amount_cents,currency,method,idempotency_key,recorded_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',[companyId,invoiceId,plan.payment.amountCents,plan.payment.currency,plan.payment.method,plan.payment.idempotencyKey,plan.payment.recordedAt])).rows[0];
 if(!receipt) throw Error('Payment receipt failed');
 const updated=(await client.query('SELECT '+columns+' FROM service_invoices WHERE company_id=$1 AND id=$2',[companyId,invoiceId])).rows[0];
 if(!updated||updated.paidCents!==plan.invoice.paidCents||updated.status!==plan.invoice.status) throw Error('Receipt balance mismatch');
 return {created:true,paymentId:receipt.id,invoice:updated};
}
