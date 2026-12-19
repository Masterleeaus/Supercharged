import test from 'node:test';
import assert from 'node:assert/strict';
import {projectBookingToPayment,readCustomerCareAssessment} from '../../server/modules/business/customer-care-assessment.mjs';

const done={jobStatus:'completed',completion:'verified'};
const invoice=(status,total,paid,count)=>({status,evidence:'recorded',financialFacts:{totalCents:total,recordedPaidCents:paid,balanceCents:total-paid,recordedReceiptCount:count}});
const states=[
 ['draft job',{jobStatus:'draft',completion:'not_completed'},[],'job_draft','review_scheduling'],
 ['scheduled',{jobStatus:'scheduled',completion:'not_completed'},[],'scheduled','await_service'],
 ['started',{jobStatus:'in_progress',completion:'not_completed'},[],'in_progress','await_completion'],
 ['cancelled',{jobStatus:'cancelled',completion:'not_completed'},[],'cancelled',null],
 ['unverified completion',{jobStatus:'completed',completion:'unverified'},[],'completion_unverified','review_completion_evidence'],
 ['completed without invoice',done,[],'completion_verified','review_invoice_preparation'],
 ['draft invoice',done,[{status:'draft',evidence:'not_payable'}],'invoice_draft','review_invoice_issue'],
 ['void invoice',done,[{status:'void',evidence:'not_payable'}],'invoice_void','review_invoice_replacement'],
 ['issued',done,[invoice('sent',100,0,0)],'invoice_issued','await_payment'],
 ['partial',done,[invoice('partial',100,25,1)],'partial_payment_recorded','review_outstanding_balance'],
 ['overdue partial',done,[invoice('overdue',100,25,1)],'partial_payment_recorded','review_outstanding_balance'],
 ['recorded full payment',done,[invoice('paid',100,100,1)],'payment_recorded','review_reconciliation'],
 ['zero charge',done,[invoice('paid',0,0,0)],'zero_charge_completed',null],
 ['unverified ledger',done,[{status:null,evidence:'unverified'}],'invoice_unverified','review_payment_evidence'],
 ['missing receipt',done,[invoice('paid',100,100,0)],'invoice_unverified','review_payment_evidence'],
 ['incorrect totals',done,[invoice('paid',100,101,1)],'invoice_unverified','review_payment_evidence'],
 ['paid with balance',done,[invoice('paid',100,90,1)],'invoice_unverified','review_payment_evidence'],
 ['multiple invoices',done,[invoice('paid',100,100,1),invoice('paid',100,100,1)],'conflicting_evidence','review_invoice_allocation'],
 ['invoice for unfinished job',{jobStatus:'in_progress',completion:'not_completed'},[invoice('sent',100,0,0)],'conflicting_evidence','review_job_and_invoice'],
];
for(const [name,job,invoices,stage,nextAction] of states)test(name,()=>{
 const result=projectBookingToPayment(job,invoices);
 assert.deepEqual(result,{stage,nextAction,reconciliation:stage==='zero_charge_completed'?'not_applicable':'not_established',authorityGranted:false,executionPermitted:false});
 assert.equal(Object.isFrozen(result),true);
});

test('existing tenant-pinned care assessment exposes donor-derived stage from native evidence',async()=>{
 const companyId='11111111-1111-4111-8111-111111111111',clientId='22222222-2222-4222-8222-222222222222';
 const jobId='33333333-3333-4333-8333-333333333333',visitId='44444444-4444-4444-8444-444444444444',invoiceId='55555555-5555-4555-8555-555555555555';
 const now=new Date('2026-12-19T06:00:00Z'),doneAt=new Date('2026-12-18T06:00:00Z');
 const db={async query(sql,args){
  assert.doesNotMatch(sql,/\b(?:INSERT INTO|UPDATE\s+public\.|DELETE FROM)\b/i);
  if(sql.includes('FROM work_orders')){
   assert.deepEqual(args,[companyId,clientId,jobId]);
   return {rows:[{id:jobId,companyId,clientId,status:'completed',completedAt:doneAt,transactionTime:now}]};
  }
  assert.deepEqual(args,[companyId,jobId]);
  if(sql.includes('FROM visits WHERE'))return {rows:[{id:visitId,companyId,workOrderId:jobId,status:'completed',completedAt:doneAt,techNotes:'Internal evidence'}]};
  if(sql.includes('FROM job_signoffs')||sql.includes('FROM visit_checklist_items'))return {rows:[]};
  if(sql.includes('FROM public.service_invoices'))return {rows:[{id:invoiceId,companyId,clientId,workOrderId:jobId,status:'paid',currency:'AUD',
   subtotalCents:100,taxCents:10,totalCents:110,paidCents:110,issuedAt:doneAt,paidAt:now,assessedAt:now,ledgerCents:'110',receiptCount:'1',invalidReceipt:false}]};
  assert.fail('Unexpected query');
 }};
 const result=await readCustomerCareAssessment(db,companyId,clientId,jobId);
 assert.equal(result.companyId,companyId);
 assert.equal(result.jobId,jobId);
 assert.equal(result.bookingToPayment.stage,'payment_recorded');
 assert.equal(result.bookingToPayment.reconciliation,'not_established');
 assert.equal(result.bookingToPayment.authorityGranted,false);
 assert.equal(result.sendAuthorized,false);
 assert.doesNotMatch(JSON.stringify(result),/Internal evidence/);
});
