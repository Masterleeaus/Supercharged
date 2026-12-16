/** Existing review API delegates to the canonical Customer Lifecycle proposal boundary. */
import {requestCustomerOutreachProposal} from './customer-outreach-proposal.mjs';
export {REVIEW_INVITATION_ACTION,REVIEW_INVITATION_BODY} from './customer-outreach-proposal.mjs';
export function requestCustomerReviewInvitation(db,companyId,clientId,jobId,actorId,input,deps){
 return requestCustomerOutreachProposal(db,companyId,clientId,jobId,actorId,input,deps,'review');
}
