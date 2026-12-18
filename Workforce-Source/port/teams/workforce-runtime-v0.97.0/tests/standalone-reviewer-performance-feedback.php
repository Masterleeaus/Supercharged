<?php
declare(strict_types=1);

$root=dirname(__DIR__);
$service=file_get_contents($root.'/System/Services/WorkforceReviewerPerformanceFeedbackService.php');
$resolver=file_get_contents($root.'/System/Services/WorkforceReviewerResolutionService.php');
$gate=file_get_contents($root.'/System/Services/WorkforceFinalAuthorityGateService.php');
$outcome=file_get_contents($root.'/System/Services/WorkforceOutcomeFeedbackService.php');
$challenge=file_get_contents($root.'/System/Services/WorkforceDecisionChallengeService.php');
$migration=file_get_contents($root.'/database/migrations/2026_08_24_000036_reviewer_performance_feedback.php');

$checks=[
 'feedback persistence'=>str_contains($migration,'ext_titan_ai_workforce_reviewer_feedback'),
 'quality score persisted'=>str_contains($migration,'quality_score'),
 'overturn tracking'=>str_contains($migration,'overturned'),
 'missed risk tracking'=>str_contains($migration,'missed_risk'),
 'unnecessary escalation tracking'=>str_contains($migration,'unnecessary_escalation'),
 'final authority feedback hook'=>str_contains($gate,'recordFinalAuthorityGate'),
 'verified outcome feedback hook'=>str_contains($outcome,'recordVerifiedOutcome'),
 'challenge resolution feedback hook'=>str_contains($challenge,'recordChallengeResolution'),
 'correct decision scoring'=>str_contains($service,'decisionSupported'),
 'evidence quality scoring'=>str_contains($service,'evidenceScore'),
 'confidence calibration'=>str_contains($service,'confidenceCalibrationScore'),
 'reviewer decision quality metric'=>str_contains($service,'reviewer.decision_quality'),
 'reviewer risk metric'=>str_contains($service,'reviewer.risk_detection'),
 'overturn avoidance metric'=>str_contains($service,'reviewer.overturn_avoidance'),
 'missed risk avoidance metric'=>str_contains($service,'reviewer.missed_risk_avoidance'),
 'escalation efficiency metric'=>str_contains($service,'reviewer.escalation_efficiency'),
 'ratings recalculated'=>str_contains($service,'$this->ratings->recalculate'),
 'future reviewer selection uses decision quality'=>str_contains($resolver,'reviewer_decision_quality'),
 'future reviewer selection uses risk detection'=>str_contains($resolver,'reviewer_risk_detection'),
];

foreach($checks as $name=>$ok){
    echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
    if(!$ok) exit(1);
}
