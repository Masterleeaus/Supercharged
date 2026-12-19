/** Customer Management #801. Read-side evidence composed from the existing job and finance owners. */
import { readCustomerJobCompletion } from './job-visit-store.mjs';
import { readCustomerJobInvoiceEvidence } from './service-invoice-store.mjs';

export const CUSTOMER_CARE_CONTRACT = 'customer-care-assessment.v1';

// #1113: adapt the native Field Service Workforce lifecycle/evidence-to-cash
// projection (e74cfa4523de1fc33fa7c7b867cc90accecc2923). These are canonical
// read-side facts, not a second lifecycle, settlement check or action authority.
export function projectBookingToPayment(job, invoices) {
 const view=(stage,nextAction,reconciliation='not_established')=>Object.freeze({
  stage,nextAction,reconciliation,authorityGranted:false,executionPermitted:false,
 });
 if(job.completion==='unverified')return view('completion_unverified','review_completion_evidence');
 if(job.completion!=='verified'){
  if(invoices.length)return view('conflicting_evidence','review_job_and_invoice');
  if(job.jobStatus==='cancelled')return view('cancelled',null);
  if(job.jobStatus==='draft')return view('job_draft','review_scheduling');
  if(job.jobStatus==='scheduled')return view('scheduled','await_service');
  if(job.jobStatus==='in_progress')return view('in_progress','await_completion');
  return view('completion_unverified','review_completion_evidence');
 }
 if(job.jobStatus!=='completed')return view('conflicting_evidence','review_job_and_invoice');
 if(invoices.length>1)return view('conflicting_evidence','review_invoice_allocation');
 if(!invoices.length)return view('completion_verified','review_invoice_preparation');
 const invoice=invoices[0];
 if(invoice.evidence==='unverified')return view('invoice_unverified','review_payment_evidence');
 if(invoice.evidence==='not_payable'){
  if(invoice.status==='draft')return view('invoice_draft','review_invoice_issue');
  if(invoice.status==='void')return view('invoice_void','review_invoice_replacement');
 }
 const f=invoice.financialFacts;
 if(invoice.evidence!=='recorded'||!f||![f.totalCents,f.recordedPaidCents,f.balanceCents,f.recordedReceiptCount].every(n=>Number.isSafeInteger(n)&&n>=0)||
    f.recordedPaidCents+f.balanceCents!==f.totalCents||
    (f.recordedPaidCents>0)!==(f.recordedReceiptCount>0))return view('invoice_unverified','review_payment_evidence');
 if(invoice.status==='paid'&&f.balanceCents===0){
  if(f.totalCents===0)return view('zero_charge_completed',null,'not_applicable');
  return view('payment_recorded','review_reconciliation');
 }
 if(['sent','partial','overdue'].includes(invoice.status)&&f.balanceCents>0){
  if(f.recordedPaidCents>0)return view('partial_payment_recorded','review_outstanding_balance');
  return view('invoice_issued','await_payment');
 }
 return view('invoice_unverified','review_payment_evidence');
}

/** Must run in the authenticated, tenant-pinned business transaction. No external effect. */
export async function readCustomerCareAssessment(client, companyId, clientId, jobId) {
 const job=await readCustomerJobCompletion(client,companyId,clientId,jobId);
 if(!job)return null;
 const invoices=await readCustomerJobInvoiceEvidence(client,companyId,clientId,jobId);
 const financialEvidence=invoices.some(i=>i.evidence==='unverified')?'needs_reconciliation':
   invoices.some(i=>i.evidence==='recorded')?'recorded':'unavailable';
 // Completion eligibility is independent of sentiment, invoice settlement and reported complaints.
 // Actual invitation requires a separate verified identity/consent/hold/frequency/approval/receipt gate.
 const review=Object.freeze({completionEligibility:job.completion==='verified'?'eligible_for_review_assessment':
   job.completion==='not_completed'?'not_eligible':'unverified',
   sendAuthorized:false,requiredChecks:Object.freeze(['verified_contact','consent_and_suppression',
   'documented_contact_hold','frequency_and_previous_delivery','approval_and_durable_send_claim'])});
 return Object.freeze({contract:CUSTOMER_CARE_CONTRACT,companyId,clientId,jobId,assessedAt:job.assessedAt,
   jobStatus:job.jobStatus,completion:job.completion,completionSummary:job.summary,
   financialEvidence,invoices:Object.freeze(invoices),review,sendAuthorized:false,
   bookingToPayment:projectBookingToPayment(job,invoices)});
}
