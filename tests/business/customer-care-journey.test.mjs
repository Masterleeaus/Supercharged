import test from 'node:test';
import assert from 'node:assert/strict';
import {projectBookingToPayment} from '../../server/modules/business/customer-care-assessment.mjs';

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
