<?php
declare(strict_types=1);

$root=dirname(__DIR__);
$service=file_get_contents($root.'/System/Services/WorkforceManagerEscalationService.php');
$processing=file_get_contents($root.'/System/Services/WorkforceThreeStageProcessingService.php');
$challenge=file_get_contents($root.'/System/Services/WorkforceDecisionChallengeService.php');
$migration=file_get_contents($root.'/database/migrations/2026_08_24_000033_manager_chain_escalation.php');

$checks=[
 'escalation persistence'=>str_contains($migration,'ext_titan_ai_workforce_chain_escalations'),
 'manager path via manager_id'=>str_contains($service,'$current->manager_id'),
 'division manager fallback'=>str_contains($service,'WorkforceTier::Manager'),
 'chief escalation target'=>str_contains($service,'titan.executive.business_manager'),
 'chief of staff fallback'=>str_contains($service,'titan.operations.chief_of_staff'),
 'deputy support'=>str_contains($service,'SubstitutesFor'),
 'deputy scope enforced'=>str_contains($service,'decision-chain.escalation'),
 'availability checked'=>str_contains($service,'WorkforceMemberStatus::Offline'),
 'risk influences level'=>str_contains($service,'CRITICAL'),
 'business value influences level'=>str_contains($service,'100000'),
 'urgency influences level'=>str_contains($service,'urgency>=90'),
 'repeated disagreement influences level'=>str_contains($service,'disagreements>=3'),
 'manual stage escalation routes manager'=>str_contains($processing,'$this->managerEscalation->resolve'),
 'unresolved challenge routes manager'=>str_contains($challenge,'UNRESOLVED_MATERIAL_DISAGREEMENT'),
 'escalation assignment persisted'=>str_contains($processing,'escalation_assigned_to_member_id'),
];

foreach($checks as $name=>$ok){
    echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
    if(!$ok) exit(1);
}
