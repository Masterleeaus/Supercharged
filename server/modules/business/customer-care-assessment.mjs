/** Customer Management #801. Read-side evidence composed from the existing job and finance owners. */
import { readCustomerJobCompletion } from './job-visit-store.mjs';
import { readCustomerJobInvoiceEvidence } from './service-invoice-store.mjs';

export const CUSTOMER_CARE_CONTRACT = 'customer-care-assessment.v1';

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
   financialEvidence,invoices:Object.freeze(invoices),review,sendAuthorized:false});
}
