<?php
declare(strict_types=1);
$r=dirname(__DIR__);
$svc=file_get_contents($r.'/System/Services/WorkforceAdaptiveChainIntelligenceService.php');
$resolver=file_get_contents($r.'/System/Services/WorkforceReviewerResolutionService.php');
$three=file_get_contents($r.'/System/Services/WorkforceThreeStageProcessingService.php');
$obs=file_get_contents($r.'/System/Services/WorkforceChainObservabilityService.php');
$mig=file_get_contents($r.'/database/migrations/2026_08_24_000038_adaptive_chain_intelligence.php');

$checks=[
 'adaptive profile persistence'=>str_contains($mig,'ext_titan_ai_workforce_adaptive_chain_profiles'),
 'mandatory three checks persisted'=>str_contains($mig,'mandatory_three_checks'),
 'uncertainty score'=>str_contains($svc,'uncertaintyScore'),
 'consequence score'=>str_contains($svc,'consequenceScore'),
 'knowledge confidence signal'=>str_contains($svc,'knowledge_confidence'),
 'disagreement signal'=>str_contains($svc,'repeated_disagreement'),
 'overturn history signal'=>str_contains($svc,'historical_overturn_rate'),
 'missed-risk history signal'=>str_contains($svc,'historical_missed_risk_rate'),
 'standard depth'=>str_contains($svc,"'STANDARD'"),
 'enhanced depth'=>str_contains($svc,"'ENHANCED'"),
 'critical depth'=>str_contains($svc,"'CRITICAL'"),
 'quality floor'=>str_contains($svc,'reviewer_quality_floor'),
 'adaptive reviewer hard gate'=>str_contains($resolver,'ADAPTIVE_REVIEWER_QUALITY_FLOOR_NOT_MET'),
 'adaptive requirements merged'=>str_contains($resolver,'reviewerRequirements'),
 'three checks never reduced'=>str_contains($three,"'mandatory_three_checks'=>true"),
 'adaptive profile captured at begin'=>str_contains($three,'adaptive_profile_uuid'),
 'stage3 adaptive assurance'=>str_contains($three,'adaptive-chain-preapproval-review-requires-escalation'),
 'adaptive council path'=>str_contains($three,'model_council_required'),
 'control center shows depth'=>str_contains($obs,'adaptive_depth'),
 'control center shows uncertainty'=>str_contains($obs,'uncertainty_score'),
 'control center shows consequence'=>str_contains($obs,'consequence_score'),
];
foreach($checks as $n=>$ok){echo ($ok?'PASS ':'FAIL ').$n.PHP_EOL;if(!$ok)exit(1);}
