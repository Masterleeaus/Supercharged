/**
 * #931/#920/#966: read-only owner-review projection over canonical verified outcome records.
 * Eligibility is not authorization. No policy writes, self-approval or grant issuance here.
 * The caller must read current scoped evidence from the authoritative store and classify effects
 * from the registered domain command, not from AI/client-supplied claims.
 */
export const MIN_VERIFIED_OUTPUTS=20;
export const MIN_OBSERVATION_DAYS=30;
const DAY=86400000;
export const CONDITIONAL_AI_NOTICE='This AI-generated output is subject to site viewing or staff confirmation.' as const;
export type AutonomyScope=Readonly<{companyId:string;domain:string;action:string;risk:string;policyRevision:string}>;
export type EvidenceRecord=Readonly<{
 scope:AutonomyScope;outputId:string;outputVersion:string;observedAt:string;verifiedAt:string|null;
 verdict:'correct'|'incorrect'|'unconfirmed'|'disputed'|'revoked';
 verifier:'owner'|'authorized_staff'|'authoritative_evidence'|'model'|null;
 final:boolean;supervised:boolean;
}>;
export type EffectKind='non_transfer'|'outgoing_transfer'|'unknown';
export type Eligibility=Readonly<{
 eligibleForOwnerReview:boolean;correctOutputs:number;observedDays:number;
 totalOutputs:number;incorrectOutputs:number;unresolvedOutputs:number;
 reason:'eligible'|'insufficient_evidence'|'unresolved_evidence'|'invalid_evidence'|'owner_transfer_only'|'unknown_effect';
}>;
const keys=['companyId','domain','action','risk','policyRevision'] as const;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(v);
const timestamp=(v:unknown):number=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(v))return NaN;
 const parsed=Date.parse(v);
 if(!Number.isFinite(parsed))return NaN;
 // Date.parse normalizes impossible dates and 24:00; neither is canonical evidence.
 const canonical=v.length===20?v.slice(0,-1)+'.000Z':v;
 return new Date(parsed).toISOString()===canonical?parsed:NaN;
};
const inScope=(a:AutonomyScope,b:AutonomyScope)=>!!a&&keys.every(k=>a[k]===b[k]);
const independent=new Set(['owner','authorized_staff','authoritative_evidence']);
export function evaluateAutonomyEligibility(scope:AutonomyScope,effect:EffectKind,evidence:readonly EvidenceRecord[],now:Date):Eligibility {
 const result=(reason:Eligibility['reason'],correctOutputs=0,observedDays=0,totalOutputs=0,incorrectOutputs=0,unresolvedOutputs=0):Eligibility=>Object.freeze({eligibleForOwnerReview:reason==='eligible',correctOutputs,observedDays,totalOutputs,incorrectOutputs,unresolvedOutputs,reason});
 if(effect==='outgoing_transfer')return result('owner_transfer_only');
 if(effect!=='non_transfer')return result('unknown_effect');
 if(!scope||!keys.every(k=>id(scope[k]))||!Array.isArray(evidence)||!(now instanceof Date)||!Number.isFinite(now.getTime()))return result('invalid_evidence');
 const end=now.getTime(),seen=new Set<string>();
 let first=Infinity,correct=0,incorrect=0,unresolved=0;
 for(const e of evidence){
   // The caller must supply one latest canonical record per distinct logical output in this scope.
   // Duplicate IDs (even different versions) fail closed rather than inflating counts.
   if(!e||!inScope(e.scope,scope)||!id(e.outputId)||!id(e.outputVersion)||seen.has(e.outputId)||typeof e.final!=='boolean'||typeof e.supervised!=='boolean'||!['correct','incorrect','unconfirmed','disputed','revoked'].includes(e.verdict))return result('invalid_evidence');
   seen.add(e.outputId);
   const observed=timestamp(e.observedAt),verified=timestamp(e.verifiedAt);
   if(!Number.isFinite(observed)||observed>end)return result('invalid_evidence');
   if(e.verdict==='incorrect'){incorrect++;continue;}
   if(e.verdict==='disputed'||e.verdict==='revoked'){unresolved++;continue;}
   if(e.verdict!=='correct'||!e.final||!e.supervised||!independent.has(e.verifier??'')||!Number.isFinite(verified)||verified<observed||verified>end){unresolved++;continue;}
   correct++;
   first=Math.min(first,observed);
 }
 const days=Number.isFinite(first)?Math.floor((end-first)/DAY):0;
 // Disputed/revoked evidence warrants owner review of the evidence before any expanded grant.
 // Ordinary unconfirmed outputs do not count; they are shown to the owner, not hidden.
 const disputed=evidence.some(e=>e.verdict==='disputed'||e.verdict==='revoked');
 return result(disputed?'unresolved_evidence':correct>=MIN_VERIFIED_OUTPUTS&&days>=MIN_OBSERVATION_DAYS?'eligible':'insufficient_evidence',correct,days,seen.size,incorrect,unresolved);
}
/** Structured presentation metadata, never a permission decision or a claim that verification occurred. */
export function conditionalOutputNotice(aiGenerated:boolean,humanVisible:boolean):typeof CONDITIONAL_AI_NOTICE|null {
 return aiGenerated===true&&humanVisible===true?CONDITIONAL_AI_NOTICE:null;
}
