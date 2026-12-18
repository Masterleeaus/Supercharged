/** #931/#966: owner-only review projection over the authoritative outcome reader.
 * No grants are written, and no permission is expanded here. The evidence reader
 * must return the latest verified record per logical output, within the exact scope.
 * Never pass client-provided evidence or action effects to this service.
 */
import { evaluateAutonomyEligibility, type AutonomyScope, type EvidenceRecord, type EffectKind } from './earned-autonomy.ts';
import { hashAction } from './approval-signing.ts';
export interface ReviewCandidate { scope:AutonomyScope; effect:EffectKind }
export interface AutonomyReviewDeps {
  currentOwner(companyId:string,actorId:string):Promise<boolean>;
  candidates(companyId:string):Promise<readonly ReviewCandidate[]>;
  evidence(scope:AutonomyScope):Promise<readonly EvidenceRecord[]>;
  now?:()=>Date;
}
export async function listEarnedAutonomyReviews(deps:AutonomyReviewDeps,companyId:string,actorId:string) {
  if(!companyId||!actorId||await deps.currentOwner(companyId,actorId)!==true)return [];
  const now=(deps.now??(()=>new Date()))();
  if(!Number.isFinite(now.getTime()))return [];
  const candidates=await deps.candidates(companyId);
  const seen=new Set<string>();
  const reviews=[];
  for(const candidate of candidates){
    if(candidate.scope.companyId!==companyId||candidate.effect!=='non_transfer')continue;
    const key=hashAction('autonomy.scope',candidate.scope);
    if(seen.has(key))continue;
    seen.add(key);
    const evidence=await deps.evidence(candidate.scope);
    const eligibility=evaluateAutonomyEligibility(candidate.scope,candidate.effect,evidence,now);
    if(!eligibility.eligibleForOwnerReview)continue;
    const ordered=[...evidence].sort((a,b)=>a.outputId.localeCompare(b.outputId));
    const evidenceDigest=hashAction('autonomy.evidence',ordered);
    reviews.push(Object.freeze({id:key,scope:Object.freeze({...candidate.scope}),evidenceDigest,eligibility,
      evaluatedAt:now.toISOString(),status:'eligible_for_owner_review' as const}));
  }
  // Recheck live owner after reading, before presenting sensitive scope evidence.
  if(await deps.currentOwner(companyId,actorId)!==true)return [];
  return reviews;
}
