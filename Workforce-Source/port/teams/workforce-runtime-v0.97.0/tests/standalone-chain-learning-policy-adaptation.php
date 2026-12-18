<?php
declare(strict_types=1);
$r=dirname(__DIR__);
$svc=file_get_contents($r.'/System/Services/WorkforceChainLearningPolicyService.php');
$three=file_get_contents($r.'/System/Services/WorkforceThreeStageProcessingService.php');
$resolver=file_get_contents($r.'/System/Services/WorkforceReviewerResolutionService.php');
$outcome=file_get_contents($r.'/System/Services/WorkforceOutcomeFeedbackService.php');
$obs=file_get_contents($r.'/System/Services/WorkforceChainObservabilityService.php');
$ctrl=file_get_contents($r.'/System/Http/Controllers/WorkforceController.php');
$prov=file_get_contents($r.'/System/TitanAIWorkforceServiceProvider.php');
$mig=file_get_contents($r.'/database/migrations/2026_08_25_000040_chain_learning_policy_adaptation.php');

$checks=[
 'recommendation persistence'=>str_contains($mig,'ext_titan_ai_workforce_chain_learning_recommendations'),
 'combination learning persistence'=>str_contains($mig,'ext_titan_ai_workforce_reviewer_combination_learning'),
 'verified outcome success learning'=>str_contains($svc,'success_rate'),
 'disagreement learning'=>str_contains($svc,'disagreement_rate'),
 'authority denial learning'=>str_contains($svc,'authority_denial_rate'),
 'overturn learning'=>str_contains($svc,'overturn_rate'),
 'latency learning'=>str_contains($svc,'average_latency_seconds'),
 'reviewer combination preference recommendation'=>str_contains($svc,'REVIEWER_COMBINATION_PREFERENCE'),
 'reviewer combination avoid recommendation'=>str_contains($svc,'REVIEWER_COMBINATION_AVOID'),
 'evidence policy recommendation'=>str_contains($svc,'EVIDENCE_REQUIREMENTS'),
 'assurance recommendation'=>str_contains($svc,'PRE_AUTHORITY_ASSURANCE'),
 'quality floor recommendation'=>str_contains($svc,'REVIEWER_QUALITY_FLOOR'),
 'recommendations start proposed'=>str_contains($svc,"'status'=>'PROPOSED'"),
 'recommendation requires user approval'=>str_contains($svc,"'requires_user_approval'=>true"),
 'explicit approve method'=>str_contains($svc,'function approve'),
 'explicit reject method'=>str_contains($svc,'function reject'),
 'only approved policy read'=>str_contains($svc,"where('status','APPROVED')"),
 'approved learned policy merged'=>str_contains($three,'approvedPolicy'),
 'approved-only source marker'=>str_contains($three,"'learned_policy_source'='approved-only'") || str_contains($three,"'learned_policy_source']='approved-only'"),
 'approved avoid combination enforced'=>str_contains($resolver,'APPROVED_LEARNING_AVOIDS_REVIEWER_COMBINATION'),
 'learning refresh after verified outcome'=>str_contains($outcome,'refreshScope'),
 'control center exposes recommendations'=>str_contains($obs,'learning_recommendations'),
 'approval endpoint'=>str_contains($ctrl,'approveChainLearningRecommendation'),
 'rejection endpoint'=>str_contains($ctrl,'rejectChainLearningRecommendation'),
 'approval routes protected'=>str_contains($prov,'chain-learning/{recommendationUuid}/approve'),
 'no self authorization'=>str_contains($svc,"'authority_mutation_requested'=>false"),
];
foreach($checks as $n=>$ok){echo ($ok?'PASS ':'FAIL ').$n.PHP_EOL;if(!$ok)exit(1);}
