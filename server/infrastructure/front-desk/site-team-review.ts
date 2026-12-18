/** Exact, read-only MVP team requests; no caller-selected tools, SQL, records or tenant.
 * Reuse the canonical registry and assigned roster. A completed review returns aggregate
 * counts only; no customer rows, model inference or record writes cross the site boundary.
 */
import type { RosterAgent } from '../../workforce/roster.ts';
export const SITE_REVIEWS = {
 waitlisted_bookings:{role:'front-desk-booking-coordinator',team:'operations',lead:'operations-team-lead',text:'Review waitlisted bookings',tool:'booking_requests.list',params:{status:'waitlisted',limit:20}},
 draft_quotes:{role:'front-desk-quote-intake',team:'sales',lead:'sales-team-lead',text:'Review draft quotes',tool:'estimates.list',params:{status:'draft',limit:20}},
} as const;
export type SiteReviewId=keyof typeof SITE_REVIEWS;
export type SiteReviewSummary={review:SiteReviewId;count:number;truncated:boolean};
export function selectSiteReview(role:string,text:string):SiteReviewId|null {
 for(const key of Object.keys(SITE_REVIEWS) as SiteReviewId[]) {
  const review=SITE_REVIEWS[key];if(review.role===role && review.text===text)return key;
 }
 return null;
}
export function isSiteReview(value:unknown):value is SiteReviewId {
 return typeof value==='string' && Object.hasOwn(SITE_REVIEWS,value);
}
export type SiteReviewAssignment={agentId:string;leadId:string};
export function reviewAgent(companyId:string,rows:readonly RosterAgent[],id:SiteReviewId):SiteReviewAssignment|null {
 const review=SITE_REVIEWS[id];
 const inTeam=rows.filter(a=>a.companyId===companyId && (a.teamId===review.team || a.teamId==='team-'+review.team));
 const leads=inTeam.filter(a=>a.roleId===review.lead);
 const specialists=inTeam.filter(a=>a.roleId===review.role);
 if(leads.length!==1 || specialists.length!==1 || leads[0].status!=='active' || specialists[0].status!=='active')return null;
 const specialist=specialists[0];
 if(!['suggest','auto','predictive'].includes(specialist.autonomy)||!specialist.permissions.includes(review.tool))return null;
 return {agentId:specialist.agentId,leadId:leads[0].agentId};
}
export function reviewSummary(id:SiteReviewId,output:Record<string,unknown>):SiteReviewSummary|null {
 const n=output.count;
 if(typeof n!=='number'||!Number.isSafeInteger(n)||n<0||n>20||typeof output.truncated!=='boolean')return null;
 return {review:id,count:n,truncated:output.truncated};
}
export function encodeReviewSummary(summary:SiteReviewSummary):string {
 return ['site_review',summary.review,summary.count,summary.truncated?'more':'complete'].join(':');
}
export function decodeReviewSummary(reason:unknown):SiteReviewSummary|null {
 if(typeof reason!=='string')return null;
 const m=/^site_review:(waitlisted_bookings|draft_quotes):(0|[1-9][0-9]?):(more|complete)$/.exec(reason);
 if(!m || !isSiteReview(m[1]) || Number(m[2])>20)return null;
 return {review:m[1],count:Number(m[2]),truncated:m[3]==='more'};
}
