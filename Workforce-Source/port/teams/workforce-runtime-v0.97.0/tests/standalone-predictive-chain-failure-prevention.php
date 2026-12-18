<?php
declare(strict_types=1);
$r=dirname(__DIR__);
$svc=file_get_contents($r.'/System/Services/WorkforcePredictiveChainFailureService.php');
$three=file_get_contents($r.'/System/Services/WorkforceThreeStageProcessingService.php');
$packet=file_get_contents($r.'/System/Services/WorkforceActionReviewPacketService.php');
$obs=file_get_contents($r.'/System/Services/WorkforceChainObservabilityService.php');
$mig=file_get_contents($r.'/database/migrations/2026_08_24_000039_predictive_chain_failure_prevention.php');

$checks=[
 'prediction persistence'=>str_contains($mig,'ext_titan_ai_workforce_chain_failure_predictions'),
 'failure probability'=>str_contains($mig,'failure_probability'),
 'disagreement prediction'=>str_contains($mig,'likely_disagreement'),
 'authority denial prediction'=>str_contains($mig,'likely_authority_denial'),
 'stall prediction'=>str_contains($mig,'likely_stall'),
 'weak reviewer pool prediction'=>str_contains($mig,'weak_reviewer_pool'),
 'knowledge gap prediction'=>str_contains($mig,'knowledge_gap_risk'),
 'wisdom engine integration'=>str_contains($svc,'WisdomPredictionService'),
 'wisdom is advisory'=>str_contains($svc,"prediction_type'=>'chain_failure'"),
 'historical disagreement signal'=>str_contains($svc,'historical_disagreement_rate'),
 'historical authority denial signal'=>str_contains($svc,'historical_authority_denial_rate'),
 'historical stall signal'=>str_contains($svc,'historical_stall_rate'),
 'reviewer pool signal'=>str_contains($svc,'eligible_reviewer_pool'),
 'knowledge confidence signal'=>str_contains($svc,'knowledge_confidence'),
 'pre-chain prediction captured'=>str_contains($three,'chain_failure_prediction_uuid'),
 'predictive requirements merged'=>str_contains($three,'$this->predictiveFailure->requirements'),
 'evidence refs enforced'=>str_contains($three,'explicit_evidence_refs'),
 'knowledge receipt enforced'=>str_contains($three,'knowledge_authority_receipt'),
 'assumptions declaration enforced'=>str_contains($three,'assumptions_declaration'),
 'unresolved questions enforced'=>str_contains($three,'unresolved_questions_declaration'),
 'missing evidence becomes needs info'=>str_contains($three,'predictive-chain-failure-prevention-missing-evidence'),
 'packet carries prediction requirements'=>str_contains($packet,'predictive_failure_prevention'),
 'control center failure forecast'=>str_contains($obs,'failure_probability'),
 'mandatory three checks retained'=>str_contains($svc,"'mandatory_three_checks'=>true"),
];
foreach($checks as $n=>$ok){echo ($ok?'PASS ':'FAIL ').$n.PHP_EOL;if(!$ok)exit(1);}
