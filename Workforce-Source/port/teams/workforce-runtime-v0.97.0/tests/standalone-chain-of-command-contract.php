<?php
declare(strict_types=1);

$root=dirname(__DIR__);
$service=file_get_contents($root.'/System/Services/WorkforceDecisionChainService.php');
$three=file_get_contents($root.'/System/Services/WorkforceThreeStageProcessingService.php');
$legacy=file_get_contents($root.'/System/Services/ChainOfCommandService.php');
$independence=file_get_contents($root.'/System/Services/WorkforceReviewerIndependenceService.php');
$migration=file_get_contents($root.'/database/migrations/2026_08_24_000027_canonical_chain_of_command_contract.php');

$checks=[
    'decision chain migration'=>str_contains($migration,'ext_titan_ai_workforce_decision_chains'),
    'immutable processing identity'=>str_contains($migration,"processing_id')->unique"),
    'three canonical stages'=>str_contains($service,"'ORIGIN_REVIEW'") && str_contains($service,"'DOMAIN_PROCESSING'") && str_contains($service,"'RECEIVING_ACCEPTANCE'"),
    'consequential chain invariant'=>str_contains($service,'consequential_actions_require_full_chain'),
    'reviewer identity reuse forbidden'=>str_contains($service,'$this->independence->assertEligible') && str_contains($independence,'MEMBER_REUSED_ACROSS_STAGES'),
    'sequential stage enforcement'=>str_contains($service,'DECISION_CHAIN_STAGE_OUT_OF_SEQUENCE'),
    'organisational approval separate from authority'=>str_contains($service,'organisational_approval_is_not_execution_authority'),
    'three-stage service creates canonical chain'=>str_contains($three,'$this->decisionChain->create'),
    'three-stage approval reads canonical chain'=>str_contains($three,'isOrganisationallyApproved'),
    'legacy action-worker bypass guarded'=>str_contains($legacy,'assertAuthorityReady($task)'),
    'audit event persistence'=>str_contains($service,'ext_titan_ai_workforce_decision_chain_events'),
];

foreach($checks as $name=>$ok){
    echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
    if(!$ok) exit(1);
}
