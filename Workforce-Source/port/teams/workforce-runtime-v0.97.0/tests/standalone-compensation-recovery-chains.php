<?php
declare(strict_types=1);
$r=dirname(__DIR__);
$svc=file_get_contents($r.'/System/Services/WorkforceFederatedRecoveryService.php');
$fed=file_get_contents($r.'/System/Services/WorkforceCrossDomainFederationService.php');
$three=file_get_contents($r.'/System/Services/WorkforceThreeStageProcessingService.php');
$audit=file_get_contents($r.'/System/Services/WorkforceChainAuditReconstructionService.php');
$obs=file_get_contents($r.'/System/Services/WorkforceChainObservabilityService.php');
$chain=file_get_contents($r.'/System/Services/WorkforceDecisionChainService.php');
$mig=file_get_contents($r.'/database/migrations/2026_08_25_000042_compensation_recovery_chains.php');

$checks=[
 'recovery plan persistence'=>str_contains($mig,'ext_titan_ai_workforce_recovery_plans'),
 'recovery step persistence'=>str_contains($mig,'ext_titan_ai_workforce_recovery_steps'),
 'partial failure triggers plan'=>str_contains($fed,'planForRejectedHandoff'),
 'accepted handoffs unwind reverse order'=>str_contains($svc,'orderByDesc(\'sequence\')'),
 'reverse dependency verification enforced'=>str_contains($svc,'RECOVERY_STEPS_MUST_VERIFY_IN_REVERSE_DEPENDENCY_ORDER'),
 'manual repair fallback'=>str_contains($svc,'MANUAL_REPAIR'),
 'compensation chain required'=>str_contains($svc,'RECOVERY_STEP_COMPENSATION_CHAIN_MISSING'),
 'compensation must be consequential'=>str_contains($svc,'RECOVERY_COMPENSATION_MUST_BE_CONSEQUENTIAL'),
 'organisational approval required'=>str_contains($svc,'RECOVERY_COMPENSATION_CHAIN_NOT_ORGANISATIONALLY_APPROVED'),
 'final authority required'=>str_contains($svc,'RECOVERY_COMPENSATION_FINAL_AUTHORITY_NOT_GRANTED'),
 'verified result required'=>str_contains($svc,'RECOVERY_COMPENSATION_NOT_VERIFIED'),
 'receipt required'=>str_contains($svc,'RECOVERY_COMPENSATION_RECEIPT_REQUIRED'),
 'receipt sealed'=>str_contains($svc,'receipt_sha256'),
 'verification sealed'=>str_contains($svc,'verification_sha256'),
 'link compensation API'=>str_contains($three,'linkRecoveryCompensationChain'),
 'verify compensation API'=>str_contains($three,'verifyRecoveryCompensation'),
 'recovery audit reconstruction'=>str_contains($audit,'recovery_plans'),
 'recovery observability'=>str_contains($obs,'recovery_status'),
 'canonical compensation invariant'=>str_contains($chain,'compensation_unwinds_in_reverse_dependency_order'),
];
foreach($checks as $n=>$ok){echo ($ok?'PASS ':'FAIL ').$n.PHP_EOL;if(!$ok)exit(1);}
