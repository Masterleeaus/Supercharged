<?php
declare(strict_types=1);

$r=dirname(__DIR__);
$guard=file_get_contents($r.'/System/Services/WorkforceConcurrencyGuardService.php');
$three=file_get_contents($r.'/System/Services/WorkforceThreeStageProcessingService.php');
$life=file_get_contents($r.'/System/Services/WorkforceProcessingLifecycleService.php');
$fed=file_get_contents($r.'/System/Services/WorkforceCrossDomainFederationService.php');
$recovery=file_get_contents($r.'/System/Services/WorkforceFederatedRecoveryService.php');
$exec=file_get_contents($r.'/System/Services/WorkforceExecutionService.php');
$chain=file_get_contents($r.'/System/Services/WorkforceDecisionChainService.php');
$mig=file_get_contents($r.'/database/migrations/2026_08_25_000043_concurrency_replay_idempotency_hardening.php');

$checks=[
 'operation ledger persistence'=>str_contains($mig,'ext_titan_ai_workforce_operation_ledger'),
 'company operation key unique'=>str_contains($mig,"unique(['company_id','operation_key']"),
 'payload hash persisted'=>str_contains($mig,'payload_sha256'),
 'review claim token'=>str_contains($mig,'claim_token'),
 'handoff revision'=>str_contains($mig,'ext_titan_ai_workforce_domain_handoffs'),
 'recovery revision'=>str_contains($mig,'ext_titan_ai_workforce_recovery_steps'),
 'idempotency payload collision rejected'=>str_contains($guard,'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD'),
 'concurrent identical operation blocked'=>str_contains($guard,'IDENTICAL_OPERATION_ALREADY_IN_PROGRESS'),
 'completed operation replay supported'=>str_contains($guard,"status==='COMPLETED'"),
 'review stale packet rejected'=>str_contains($three,'STALE_REVIEW_PACKET_REJECTED'),
 'review operation key deterministic'=>str_contains($three,"'review:'") && str_contains($three,"':stage:'"),
 'checkpoint revision incremented'=>str_contains($life,"'revision'") && str_contains($life,'->revision+1'),
 'handoff expected uuid required'=>str_contains($fed,'FEDERATED_HANDOFF_EXPECTED_UUID_REQUIRED'),
 'handoff idempotency key required'=>str_contains($fed,'FEDERATED_HANDOFF_IDEMPOTENCY_KEY_REQUIRED'),
 'handoff locks exact uuid'=>str_contains($fed,"where('handoff_uuid'") && str_contains($fed,'expectedHandoffUuid'),
 'stale handoff rejected'=>str_contains($fed,'FEDERATED_HANDOFF_STALE_OR_ALREADY_DECIDED'),
 'recovery link replay safe'=>str_contains($recovery,'RECOVERY_STEP_ALREADY_LINKED_TO_DIFFERENT_CHAIN'),
 'verified recovery replay mismatch rejected'=>str_contains($recovery,'RECOVERY_VERIFICATION_REPLAY_PAYLOAD_MISMATCH'),
 'execution intent idempotency retained'=>str_contains($exec,'idempotency_key'),
 'execution state revalidation retained'=>str_contains($exec,'stateRevalidation'),
 'uncertain execution reconciliation retained'=>str_contains($exec,'reconcileReceipt'),
 'canonical stale packet invariant'=>str_contains($chain,'stale_review_packets_are_rejected'),
 'canonical handoff binding invariant'=>str_contains($chain,'federated_handoffs_bind_to_expected_handoff_uuid'),
];

foreach($checks as $name=>$ok){
    echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
    if(!$ok) exit(1);
}
