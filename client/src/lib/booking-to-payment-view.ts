// #1113: display-only projection of the canonical customer care assessment.
const stages = {
  job_draft: ["review_scheduling", "Job draft", "Review scheduling"],
  scheduled: ["await_service", "Scheduled", "Await service"],
  in_progress: ["await_completion", "In progress", "Await completion evidence"],
  cancelled: [null, "Cancelled", "No further action indicated"],
  completion_unverified: ["review_completion_evidence", "Completion unverified", "Review completion evidence"],
  conflicting_evidence: [null, "Conflicting records", "Review job and invoice records"],
  completion_verified: ["review_invoice_preparation", "Completion verified", "Review invoice preparation"],
  invoice_draft: ["review_invoice_issue", "Invoice draft", "Review invoice issue"],
  invoice_void: ["review_invoice_replacement", "Invoice void", "Review invoice replacement"],
  invoice_unverified: ["review_payment_evidence", "Invoice evidence unverified", "Review payment evidence"],
  invoice_issued: ["await_payment", "Invoice issued", "Await payment"],
  partial_payment_recorded: ["review_outstanding_balance", "Partial payment recorded", "Review outstanding balance"],
  payment_recorded: ["review_reconciliation", "Payment recorded", "Review independent reconciliation"],
  zero_charge_completed: [null, "Zero-charge completion", "No payment required"],
} as const;
type Stage=keyof typeof stages;
type Scope={companyId:string;clientId:string;jobId:string;jobStatus:string};
function record(value:unknown):Record<string,unknown>|null {
  return value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
}
function invalid():never { throw new Error("Booking-to-payment evidence unavailable. Refresh the job."); }
export function bookingToPaymentView(value:unknown,scope:Scope) {
  const row=record(value);
  if(!row||row.contract!=="customer-care-assessment.v1"||row.companyId!==scope.companyId||
    row.clientId!==scope.clientId||row.jobId!==scope.jobId||row.jobStatus!==scope.jobStatus||
    row.sendAuthorized!==false||typeof row.assessedAt!=="string"||!Number.isFinite(Date.parse(row.assessedAt)))return invalid();
  // Older servers may not yet return this optional additive projection.
  if(!Object.hasOwn(row,"bookingToPayment"))return null;
  const projection=record(row.bookingToPayment);
  if(!projection||typeof projection.stage!=="string"||!Object.hasOwn(stages,projection.stage)||
    projection.authorityGranted!==false||projection.executionPermitted!==false)return invalid();
  const stage=projection.stage as Stage;
  const [action,label,next]=stages[stage];
  if(stage==="conflicting_evidence"){
    if(projection.nextAction!=="review_job_and_invoice"&&projection.nextAction!=="review_invoice_allocation")return invalid();
  }else if(projection.nextAction!==action)return invalid();
  if(projection.reconciliation!==(stage==="zero_charge_completed"?"not_applicable":"not_established"))return invalid();
  const completion=stage==="completion_unverified"?"unverified":
    ["job_draft","scheduled","in_progress","cancelled"].includes(stage)?"not_completed":
    stage==="conflicting_evidence"?null:"verified";
  if(completion!==null&&row.completion!==completion)return invalid();
  if(completion==="verified"&&scope.jobStatus!=="completed")return invalid();
  if(stage==="job_draft"&&scope.jobStatus!=="draft"||
    stage==="scheduled"&&scope.jobStatus!=="scheduled"||
    stage==="in_progress"&&scope.jobStatus!=="in_progress"||
    stage==="cancelled"&&scope.jobStatus!=="cancelled")return invalid();
  return Object.freeze({stage,label,next,assessedAt:row.assessedAt});
}
