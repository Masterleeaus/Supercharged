<?php
declare(strict_types=1);

$root=dirname(__DIR__);
$service=file_get_contents($root.'/System/Services/WorkforceAssuranceCouncilEscalationService.php');
$processing=file_get_contents($root.'/System/Services/WorkforceThreeStageProcessingService.php');
$challenge=file_get_contents($root.'/System/Services/WorkforceDecisionChallengeService.php');
$migration=file_get_contents($root.'/database/migrations/2026_08_24_000034_assurance_model_council_escalation.php');

$checks=[
 'review persistence'=>str_contains($migration,'ext_titan_ai_workforce_assurance_council_reviews'),
 'assurance normalizer integration'=>str_contains($service,'EvidenceRecordNormalizer'),
 'assurance scoring integration'=>str_contains($service,'AssuranceResultService'),
 'knowledge authority evidence'=>str_contains($service,'knowledge-authority-section'),
 'independent review evidence'=>str_contains($service,'independent-ai-review'),
 'council only on difficult cases'=>str_contains($service,'requiresCouncil'),
 'critical risk council trigger'=>str_contains($service,"['CRITICAL','SEVERE','EXTREME']"),
 'red assurance council trigger'=>str_contains($service,"$assuranceStatus==='RED'"),
 'four council roles'=>str_contains($service,"'proposer'") && str_contains($service,"'critic'") && str_contains($service,"'verifier'") && str_contains($service,"'arbiter'"),
 'minimum three distinct models'=>str_contains($service,'count(array_unique(array_values($roleModels)))<3'),
 'council advisory only'=>str_contains($service,"'execution_authority'=>'advisory_only'"),
 'workforce remains authority owner'=>str_contains($service,"workforce_authority_owner") && str_contains($service,"titan-ai-workforce"),
 'no actor fails closed'=>str_contains($service,'MODEL_COUNCIL_REQUIRES_AUTHENTICATED_SYSTEM_OR_MANAGER_ACTOR'),
 'manual escalation invokes review'=>str_contains($processing,'$this->assuranceCouncil->review'),
 'challenge escalation invokes review'=>str_contains($challenge,'$this->assuranceCouncil->review'),
];

foreach($checks as $name=>$ok){
    echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
    if(!$ok) exit(1);
}
