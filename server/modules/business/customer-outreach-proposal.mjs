/** Customer Lifecycle Module #801: one canonical approval proposal path.
 * The caller pins the verified tenant transaction. A proposal is never send authority. */
import { createHash } from 'node:crypto';
import { readCustomerJobCompletion } from './job-visit-store.mjs';
import { readRebookingOpportunities } from './rebooking-opportunity.mjs';
import { BusinessHttpError } from './business-http.mjs';
import { normaliseAddress } from '../comms/suppression.ts';

export const REVIEW_INVITATION_ACTION='customer.review_invitation';
export const REVIEW_INVITATION_BODY='Thank you for choosing us. We welcome your honest review of your recent service, whether positive or negative. If you would like to leave a review, please reply and we will provide the review link.';
export const REBOOKING_ACTION='customer.rebooking_followup';
export const REBOOKING_BODY='Thank you for choosing us previously. If you would like to arrange another service, please reply and we can discuss your requirements. There is no obligation.';
const definitions=Object.freeze({
 review:Object.freeze({action:REVIEW_INVITATION_ACTION,subject:'How was your service?',body:REVIEW_INVITATION_BODY,contract:'customer.review_invitation.v1'}),
 rebooking:Object.freeze({action:REBOOKING_ACTION,subject:'Would you like to arrange another service?',body:REBOOKING_BODY,contract:'customer.rebooking_followup.v1'}),
});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const validId=v=>typeof v==='string'&&UUID.test(v);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const block=message=>{throw new BusinessHttpError(409,message);};
const statuses=new Set(['pending','approved','rejected','expired','revoked']);

export async function requestCustomerOutreachProposal(db,companyId,clientId,jobId,actorId,input,deps,kind){
 if(!Object.hasOwn(definitions,kind)||![companyId,clientId,jobId].every(validId)||
    typeof actorId!=='string'||!actorId.trim()||actorId.length>255||
    input?.confirmedContact!==true||input?.confirmedNoContactHold!==true||
    typeof input.email!=='string'||!deps?.gate||typeof deps.gate.check!=='function'||typeof deps.requestApproval!=='function')
  throw new TypeError('Invalid customer outreach proposal');
 const cfg=definitions[kind];
 const rebooking=kind==='rebooking';
 const serviceId=rebooking?input.serviceId:null;
 if(rebooking&&(!validId(serviceId)||!Number.isInteger(input.inactiveDays)||input.inactiveDays<1||input.inactiveDays>3650))throw new TypeError('Invalid rebooking evidence');
 // Preserve the established review advisory key for rolling upgrades; both proposal types
 // serialize across the same customer, all jobs, actors and service cycles.
 await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[companyId+':customer-review:'+clientId]);
 const job=await readCustomerJobCompletion(db,companyId,clientId,jobId);
 if(!job)return null;
 if(job.completion!=='verified')block('Verified parent-job completion required');
 if(rebooking){
  const snapshot=await readRebookingOpportunities(db,companyId,clientId,input.inactiveDays);
  const current=snapshot?.opportunities.find(o=>o.serviceId===serviceId);
  if(!current||current.status!=='due_for_review'||current.lastCompletedJobId!==jobId||
     current.lastCompletedAt!==job.summary.facts.completedAt)block('Rebooking opportunity changed; refresh the assessment');
 }
 // The existing complaints table is not a desk_app write authority. Read only the scoped
 // boolean from the reviewed database function; missing/unknown evidence fails closed.
 const holds=(await db.query('SELECT public.business_customer_outreach_hold($1,$2,$3) AS hold',[companyId,actorId,clientId])).rows;
 if(holds.length!==1||holds[0].hold!==false)block('Customer complaint or contact hold requires reconciliation');
 const rows=(await db.query('SELECT id,company_id AS "companyId",email FROM public.clients WHERE company_id=$1 AND id=$2 FOR UPDATE',[companyId,clientId])).rows;
 if(rows.length!==1||rows[0].id!==clientId||rows[0].companyId!==companyId)block('Customer contact unavailable');
 const address=normaliseAddress('email',rows[0].email);
 if(!address||normaliseAddress('email',input.email)!==address)block('Customer contact changed; verify it again');
 const matches=(await db.query('SELECT id FROM public.clients WHERE company_id=$1 AND lower(btrim(email))=$2 ORDER BY id LIMIT 2',[companyId,address])).rows;
 if(matches.length!==1||matches[0].id!==clientId)block('Customer contact is ambiguous');
 // The last completed job identifies the eligibility cycle; a changed lapse interval,
 // request actor or retry cannot generate another proposal for that same service cycle.
 const effectKey=hash(rebooking?[cfg.contract,companyId,clientId,serviceId,jobId]:[cfg.contract,companyId,jobId]);
 const contactHash=hash(['email',address]);
 const contentHash=hash([cfg.subject,cfg.body]);
 const previous=(await db.query(`SELECT id,status,params FROM public.approvals WHERE company_id=$1 AND action=$2 AND params->>'effectKey'=$3 ORDER BY created_at LIMIT 2`,[companyId,cfg.action,effectKey])).rows;
 const base={companyId,clientId,jobId,...(rebooking?{serviceId}:{})};
 if(previous.length){
  const p=previous[0];
  if(previous.length!==1||typeof p.id!=='string'||!p.id||!statuses.has(p.status)||p.params?.clientId!==clientId||p.params?.jobId!==jobId||p.params?.contactHash!==contactHash||p.params?.contentHash!==contentHash||
     (rebooking&&(p.params?.serviceId!==serviceId||p.params?.verifiedCompletionAt!==job.summary.facts.completedAt)))
   block('Existing outreach proposal requires reconciliation');
  return {...base,approvalId:p.id,approvalStatus:p.status,replayed:true,sendAuthorized:false};
 }
 // A recent proposal is a conservative frequency hold, not proof of delivery.
 const recent=(await db.query(`SELECT EXISTS (SELECT 1 FROM public.approvals WHERE company_id=$1 AND action=ANY($2::text[]) AND params->>'clientId'=$3 AND created_at>=now()-interval '30 days') AS recent`,[companyId,[REVIEW_INVITATION_ACTION,REBOOKING_ACTION],clientId])).rows;
 if(recent.length!==1||recent[0].recent!==false)block('Recent customer outreach proposal requires reconciliation');
 const check={companyId,channel:'email',address,surface:'marketing',actorId};
 const decision=await deps.gate.check(check);
 if(decision?.allowed!==true){
  if(decision?.allowed===false)await deps.gate.recordBlock(check,decision.reason);
  block('Customer contact is not currently eligible for outreach');
 }
 const params={clientId,jobId,effectKey,channel:'email',contactHash,contentHash,subject:cfg.subject,body:cfg.body,
  verifiedCompletionAt:job.summary.facts.completedAt,contactConfirmedBy:actorId,contactHoldAttestedBy:actorId,
  ...(rebooking?{serviceId,inactiveDays:input.inactiveDays}:{})};
 const result=await deps.requestApproval({companyId,requestedBy:actorId,agentId:null,action:cfg.action,params,
  context:{source:'customer-care',contract:cfg.contract,proposalOnly:true},urgency:'normal',ttlMs:24*60*60*1000});
 if(!result?.approval?.id||!statuses.has(result.status))throw Error('Outreach proposal persistence unavailable');
 return {...base,approvalId:result.approval.id,approvalStatus:result.status,replayed:false,sendAuthorized:false};
}
export function requestCustomerRebookingProposal(db,companyId,clientId,jobId,actorId,input,deps){
 return requestCustomerOutreachProposal(db,companyId,clientId,jobId,actorId,input,deps,'rebooking');
}
