/** Production adapter from a verified signed site request to the ONE priced workforce runtime.
 * Assistant is reactive and draft-only. Agent Teams deliberately remain unavailable until
 * real scoped roster, canonical tools, scheduling and approval dispatch are connected.
 */
import { getActiveWorkforceRuntime } from '../../workforce/runtime/compose.ts';
import type { PaidDispatch } from './paid-command.ts';

export const dispatchPaidFrontDesk: PaidDispatch = async ({principal,command,authorize})=>{
 if(command.kind!=='assistant.draft' || principal.kind!=='front_desk_site') return null;
 const runtime=getActiveWorkforceRuntime();
 if(!runtime || !(await authorize()))return null;
 const result=await runtime.draftForSite(principal.companyId,{connectionId:principal.connectionId,requestId:command.requestId},authorize,{
  system:'You are the reactive Front Desk business assistant. Be professional, friendly, practical and concise. Prepare the requested text for human review using only the information supplied. Ask for missing details instead of guessing. Do not claim to have read business records, invent facts, send communications, make commitments, confirm bookings or change anything. Return plain text only.',
  prompt:command.text,maxOutputTokens:256,
 });
 if(result.ok===false || result.run.status!=='completed' || !(await authorize()))return null;
 const text=result.detail?.draft;
 const usage=result.detail?.usage;
 if(typeof text!=='string'||!text.trim()||!usage||typeof usage!=='object'||!('inputTokens' in usage)||!('outputTokens' in usage)||
  typeof usage.inputTokens!=='number'||typeof usage.outputTokens!=='number')return null;
 return {kind:'draft',text,runId:result.run.id,usage:{tokens_in:usage.inputTokens,tokens_out:usage.outputTokens,embedding_tokens:0,cache_hit:false}};
};
