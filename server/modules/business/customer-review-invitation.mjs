/** Customer Management #801: one durable invitation proposal per completed job.
 * Uses the existing ApprovalService; a proposal/approval is NOT a delivery receipt.
 * No sender, new ledger, or caller-supplied body, job status, consent or price. */
import { createHash } from 'node:crypto';
import { readCustomerJobCompletion } from './job-visit-store.mjs';
import { BusinessHttpError } from './business-http.mjs';
import { normaliseAddress } from '../comms/suppression.ts';

export const REVIEW_INVITATION_ACTION='customer.review_invitation';
export const REVIEW_INVITATION_BODY='Thank you for choosing us. We welcome your honest review of your recent service, whether positive or negative. If you would like to leave a review, please reply and we will provide the review link.';
const SUBJECT='How was your service?';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const block=message=>{throw new BusinessHttpError(409,message);};
const statuses=new Set(['pending','approved','rejected','expired','revoked']);

export async function requestCustomerReviewInvitation(db,companyId,clientId,jobId,actorId,input,deps){
 if(![companyId,clientId,jobId].every(v=>typeof v==='string'&&UUID.test(v))||
    typeof actorId!=='string'||!actorId.trim()||actorId.length>255||
    input?.confirmedContact!==true||input?.confirmedNoContactHold!==true||
    typeof input.email!=='string'||!deps?.gate||typeof deps.gate.check!=='function'||typeof deps.requestApproval!=='function')
  throw new TypeError('Invalid review proposal');
 // Same customer, all jobs, actors and channels serialize before looking at frequency.
 await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[companyId+':customer-review:'+clientId]);
 const job=await readCustomerJobCompletion(db,companyId,clientId,jobId);
 if(!job)return null;
 if(job.completion!=='verified')block('Verified parent-job completion required');
 const rows=(await db.query('SELECT id,company_id AS "companyId",email FROM public.clients WHERE company_id=$1 AND id=$2 FOR UPDATE',[companyId,clientId])).rows;
 if(rows.length!==1||rows[0].id!==clientId||rows[0].companyId!==companyId)block('Customer contact unavailable');
 const address=normaliseAddress('email',rows[0].email);
 if(!address||normaliseAddress('email',input.email)!==address)block('Customer contact changed; verify it again');
 const matches=(await db.query('SELECT id FROM public.clients WHERE company_id=$1 AND lower(btrim(email))=$2 ORDER BY id LIMIT 2',[companyId,address])).rows;
 if(matches.length!==1||matches[0].id!==clientId)block('Customer contact is ambiguous');
 const effectKey=hash(['customer.review_invitation.v1',companyId,jobId]);
 const contactHash=hash(['email',address]);
 const contentHash=hash([SUBJECT,REVIEW_INVITATION_BODY]);
 const previous=(await db.query(`SELECT id,status,params FROM public.approvals WHERE company_id=$1 AND action=$2 AND params->>'effectKey'=$3 ORDER BY created_at LIMIT 2`,[companyId,REVIEW_INVITATION_ACTION,effectKey])).rows;
 if(previous.length){
  const p=previous[0];
  if(previous.length!==1||typeof p.id!=='string'||!p.id||!statuses.has(p.status)||p.params?.clientId!==clientId||p.params?.jobId!==jobId||p.params?.contactHash!==contactHash||p.params?.contentHash!==contentHash)
   block('Existing review proposal requires reconciliation');
  return {companyId,clientId,jobId,approvalId:p.id,approvalStatus:p.status,replayed:true,sendAuthorized:false};
 }
 // A recent proposal is a conservative frequency hold, NOT proof of delivery.
 const recent=(await db.query(`SELECT EXISTS (SELECT 1 FROM public.approvals WHERE company_id=$1 AND action=$2 AND params->>'clientId'=$3 AND created_at>=now()-interval '30 days') AS recent`,[companyId,REVIEW_INVITATION_ACTION,clientId])).rows;
 if(recent.length!==1||recent[0].recent!==false)block('Recent review proposal requires reconciliation');
 const check={companyId,channel:'email',address,surface:'marketing',actorId};
 const decision=await deps.gate.check(check);
 if(decision?.allowed!==true){
  if(decision?.allowed===false)await deps.gate.recordBlock(check,decision.reason);
  block('Customer contact is not currently eligible for outreach');
 }
 const params={clientId,jobId,effectKey,channel:'email',contactHash,contentHash,subject:SUBJECT,body:REVIEW_INVITATION_BODY,
  verifiedCompletionAt:job.summary.facts.completedAt,contactConfirmedBy:actorId,contactHoldAttestedBy:actorId};
 const result=await deps.requestApproval({companyId,requestedBy:actorId,agentId:null,action:REVIEW_INVITATION_ACTION,params,
  context:{source:'customer-care',contract:'customer.review_invitation.v1',proposalOnly:true},urgency:'normal',ttlMs:24*60*60*1000});
 if(!result?.approval?.id||!statuses.has(result.status))throw Error('Review proposal persistence unavailable');
 return {companyId,clientId,jobId,approvalId:result.approval.id,approvalStatus:result.status,replayed:false,sendAuthorized:false};
}
