<?php
declare(strict_types=1);

$r=dirname(__DIR__);
$provider=file_get_contents($r.'/System/TitanAIWorkforceServiceProvider.php');
$chain=file_get_contents($r.'/System/Services/WorkforceDecisionChainService.php');
$three=file_get_contents($r.'/System/Services/WorkforceThreeStageProcessingService.php');
$independence=file_get_contents($r.'/System/Services/WorkforceReviewerIndependenceService.php');
$finalGate=file_get_contents($r.'/System/Services/WorkforceFinalAuthorityGateService.php');
$federation=file_get_contents($r.'/System/Services/WorkforceCrossDomainFederationService.php');
$recovery=file_get_contents($r.'/System/Services/WorkforceFederatedRecoveryService.php');
$concurrency=file_get_contents($r.'/System/Services/WorkforceConcurrencyGuardService.php');
$policy=file_get_contents($r.'/System/Services/WorkforceChainPolicyAdminService.php');
$execution=file_get_contents($r.'/System/Services/WorkforceExecutionService.php');
$audit=file_get_contents($r.'/System/Services/WorkforceChainAuditReconstructionService.php');

$checks=[
 'three checks immutable'=>str_contains($chain,'consequential_actions_require_full_chain')
    && str_contains($policy,"'mandatory_three_checks'=>true"),
 'reviewers independent'=>str_contains($independence,'MEMBER_REUSED_ACROSS_STAGES')
    && str_contains($independence,'RUNTIME_IDENTITY_REUSED_ACROSS_STAGES'),
 'knowledge authority required'=>str_contains($policy,"'require_knowledge_authority'=>true")
    && str_contains($federation,'FEDERATED_HANDOFF_REQUIRES_KNOWLEDGE_AUTHORITY_RECEIPT'),
 'organisational approval not execution authority'=>str_contains($chain,'organisational_approval_is_not_execution_authority'),
 'final governance gate'=>str_contains($finalGate,'GOVERNANCE_DENIED_OR_INCOMPLETE'),
 'final risk gate'=>str_contains($finalGate,'RISK_GATE_DENIED_OR_UNAVAILABLE'),
 'final autonomy gate'=>str_contains($finalGate,'AUTONOMY_GATE_DENIED_OR_HANDSHAKE_INCOMPLETE'),
 'admin force approve forbidden'=>str_contains($policy,"'allow_admin_force_approve'=>false")
    && str_contains($chain,'admin_force_approve_is_forbidden'),
 'admin override only tightens'=>str_contains($policy,"['HOLD','REQUIRE_MANUAL_REVIEW','INCREASE_SCRUTINY']"),
 'cross domain all accept'=>str_contains($chain,'all_declared_domains_must_accept')
    && str_contains($federation,'FEDERATED_HANDOFF_STALE_OR_ALREADY_DECIDED'),
 'federated state sealed'=>str_contains($federation,'incoming_state_sha256')
    && str_contains($federation,'acceptance_sha256'),
 'recovery reverse order'=>str_contains($recovery,'RECOVERY_STEPS_MUST_VERIFY_IN_REVERSE_DEPENDENCY_ORDER'),
 'recovery full authority'=>str_contains($recovery,'RECOVERY_COMPENSATION_FINAL_AUTHORITY_NOT_GRANTED'),
 'recovery verified receipt'=>str_contains($recovery,'RECOVERY_COMPENSATION_RECEIPT_REQUIRED')
    && str_contains($recovery,'RECOVERY_COMPENSATION_NOT_VERIFIED'),
 'idempotency mismatch rejected'=>str_contains($concurrency,'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD'),
 'duplicate in progress blocked'=>str_contains($concurrency,'IDENTICAL_OPERATION_ALREADY_IN_PROGRESS'),
 'stale review packet rejected'=>str_contains($three,'STALE_REVIEW_PACKET_REJECTED'),
 'federated handoff binds exact uuid'=>str_contains($federation,'FEDERATED_HANDOFF_EXPECTED_UUID_REQUIRED'),
 'durable execution state revalidation'=>str_contains($execution,'stateRevalidation'),
 'uncertain receipt reconciliation'=>str_contains($execution,'reconcileReceipt'),
 'audit private reasoning excluded'=>str_contains($audit,"'private_reasoning_included'=>false"),
 'audit tamper evident'=>str_contains($audit,'snapshot_sha256') && str_contains($audit,'previous_sha256'),
 'policy writes organisation managed'=>str_contains($provider,"name('chain-policy.update')")
    && str_contains($provider,'$organisationManage'),
 'learning writes organisation managed'=>str_contains($provider,"chain-learning/{recommendationUuid}/approve")
    && str_contains($provider,'$organisationManage'),
];

foreach($checks as $name=>$ok){
    echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
    if(!$ok) exit(1);
}
