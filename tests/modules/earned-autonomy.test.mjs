import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateAutonomyEligibility,conditionalOutputNotice,CONDITIONAL_AI_NOTICE} from '../../server/modules/approvals/earned-autonomy.ts';
const scope={companyId:'company-a',domain:'quotes',action:'draft',risk:'low',policyRevision:'v1'};
const start='2026-11-19T00:00:00Z',day29=new Date('2026-12-18T23:59:59Z'),day30=new Date('2026-12-19T00:00:00Z');
const record=(i,changes={})=>({scope,outputId:'output-'+i,outputVersion:'v1',observedAt:start,verifiedAt:start,verdict:'correct',verifier:'authorized_staff',final:true,supervised:true,...changes});
const records=n=>Array.from({length:n},(_,i)=>record(i));
test('20 distinct correct outputs AND 30 full observed days, eligibility only',()=>{
 assert.equal(evaluateAutonomyEligibility(scope,'non_transfer',records(19),day30).eligibleForOwnerReview,false);
 assert.equal(evaluateAutonomyEligibility(scope,'non_transfer',records(20),day29).observedDays,29);
 assert.equal(evaluateAutonomyEligibility(scope,'non_transfer',records(20),day29).eligibleForOwnerReview,false);
 const result=evaluateAutonomyEligibility(scope,'non_transfer',records(20),day30);
 assert.equal(result.eligibleForOwnerReview,true);assert.equal(result.correctOutputs,20);assert.equal(result.observedDays,30);
 assert.equal(Object.hasOwn(result,'allowed'),false);
});
test('unconfirmed, model-verified, draft, incorrect and non-supervised outputs do not count',()=>{
 const a=[...records(19),record(20,{verifier:'model'}),record(21,{final:false}),record(22,{verdict:'unconfirmed'}),record(23,{verdict:'incorrect'}),record(24,{supervised:false})];
 const result=evaluateAutonomyEligibility(scope,'non_transfer',a,day30);
 assert.equal(result.correctOutputs,19);assert.equal(result.incorrectOutputs,1);assert.equal(result.unresolvedOutputs,4);assert.equal(result.eligibleForOwnerReview,false);
});
test('duplicates, cross-company/domain/action/risk/revision and future observations fail closed',()=>{
 for(const extra of [record(0,{outputVersion:'v2'}),record(21,{scope:{...scope,companyId:'other'}}),record(21,{scope:{...scope,domain:'finance'}}),record(21,{scope:{...scope,action:'send'}}),record(21,{scope:{...scope,risk:'high'}}),record(21,{scope:{...scope,policyRevision:'v2'}}),record(21,{observedAt:'2026-12-20T00:00:00Z'})]){
  assert.equal(evaluateAutonomyEligibility(scope,'non_transfer',[...records(20),extra],day30).reason,'invalid_evidence');
 }
});
test('revocation or dispute stops eligibility; outgoing transfer never earns autonomy',()=>{
 for(const verdict of ['revoked','disputed'])assert.equal(evaluateAutonomyEligibility(scope,'non_transfer',[...records(20),record(21,{verdict})],day30).reason,'unresolved_evidence');
 assert.equal(evaluateAutonomyEligibility(scope,'outgoing_transfer',records(1000),day30).reason,'owner_transfer_only');
 assert.equal(evaluateAutonomyEligibility(scope,'unknown',records(1000),day30).eligibleForOwnerReview,false);
});
test('conditional notice is independent of autonomy level and verification history',()=>{
 assert.equal(conditionalOutputNotice(true,true),CONDITIONAL_AI_NOTICE);
 assert.equal(conditionalOutputNotice(false,true),null);
 assert.equal(conditionalOutputNotice(true,false),null);
});

test('noncanonical calendar timestamps cannot inflate observed days or verified counts',()=>{
 for(const observedAt of ['2026-10-31T24:00:00Z','2026-10-32T00:00:00Z','2026-11-00T00:00:00Z','2026-09-31T00:00:00Z']){
  assert.equal(evaluateAutonomyEligibility(scope,'non_transfer',[...records(19),record(20,{observedAt})],day30).reason,'invalid_evidence');
 }
 const unconfirmed=evaluateAutonomyEligibility(scope,'non_transfer',[...records(19),record(20,{observedAt:'2026-10-01T00:00:00Z',verifiedAt:'2026-11-31T00:00:00Z'})],day30);
 assert.equal(unconfirmed.correctOutputs,19);
 assert.equal(unconfirmed.eligibleForOwnerReview,false);
 const valid=records(20).map(r=>({...r,observedAt:'2026-11-19T00:00:00.000Z',verifiedAt:'2026-11-19T00:00:00.000Z'}));
 assert.equal(evaluateAutonomyEligibility(scope,'non_transfer',valid,day30).eligibleForOwnerReview,true);
});
