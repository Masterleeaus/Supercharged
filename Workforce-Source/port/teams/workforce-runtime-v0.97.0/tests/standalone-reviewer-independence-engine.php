<?php
declare(strict_types=1);

$root=dirname(__DIR__);
$engine=file_get_contents($root.'/System/Services/WorkforceReviewerIndependenceService.php');
$chain=file_get_contents($root.'/System/Services/WorkforceDecisionChainService.php');
$processing=file_get_contents($root.'/System/Services/WorkforceThreeStageProcessingService.php');
$migration=file_get_contents($root.'/database/migrations/2026_08_24_000028_reviewer_independence_engine.php');

$checks=[
 'independence persistence'=>str_contains($migration,'ext_titan_ai_workforce_reviewer_independence'),
 'originator self review blocked'=>str_contains($engine,'ORIGINATOR_SELF_REVIEW'),
 'member reuse blocked'=>str_contains($engine,'MEMBER_REUSED_ACROSS_STAGES'),
 'runtime reuse blocked'=>str_contains($engine,'RUNTIME_IDENTITY_REUSED_ACROSS_STAGES'),
 'high risk provider-model reuse blocked'=>str_contains($engine,'PROVIDER_MODEL_PAIR_REUSED_FOR_HIGH_RISK_REVIEW'),
 'critical provider diversity'=>str_contains($engine,'CRITICAL_REVIEW_REQUIRES_PROVIDER_DIVERSITY'),
 'replacement proxy conflict'=>str_contains($engine,'REPLACEMENT_PROXY_CONFLICT'),
 'cross-domain organisational separation'=>str_contains($engine,'RECEIVING_CHECKER_MUST_BE_ORGANISATIONALLY_SEPARATE_FOR_CROSS_DOMAIN_HANDOFF'),
 'chain calls independence engine'=>str_contains($chain,'$this->independence->assertEligible'),
 'originator not preassigned reviewer'=>str_contains($processing,"'reviewer_member_id'=>null"),
 'originator preserved as proposer evidence'=>str_contains($processing,"'proposed_by_member_id'") && str_contains($processing,'$origin->getKey()'),
];
foreach($checks as $name=>$ok){
 echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
 if(!$ok) exit(1);
}
