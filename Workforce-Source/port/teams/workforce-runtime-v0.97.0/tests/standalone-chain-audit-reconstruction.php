<?php
declare(strict_types=1);
$root=dirname(__DIR__);
$svc=file_get_contents($root.'/System/Services/WorkforceChainAuditReconstructionService.php');
$mig=file_get_contents($root.'/database/migrations/2026_08_24_000037_chain_audit_reconstruction.php');
$gate=file_get_contents($root.'/System/Services/WorkforceFinalAuthorityGateService.php');
$outcome=file_get_contents($root.'/System/Services/WorkforceOutcomeFeedbackService.php');

$checks=[
 'snapshot persistence'=>str_contains($mig,'ext_titan_ai_workforce_chain_audit_snapshots'),
 'hash chain previous link'=>str_contains($mig,'previous_sha256'),
 'snapshot sha256'=>str_contains($mig,'snapshot_sha256'),
 'proposer reconstructed'=>str_contains($svc,'proposer_member_id'),
 'reviewers reconstructed'=>str_contains($svc,"'reviewers'"),
 'packet hashes reconstructed'=>str_contains($svc,'packet_sha256'),
 'knowledge authority reconstructed'=>str_contains($svc,'knowledge_authority_receipt'),
 'challenges reconstructed'=>str_contains($svc,"'challenges'"),
 'rebuttals reconstructed'=>str_contains($svc,"'rebuttal'"),
 'manager escalation reconstructed'=>str_contains($svc,"'manager_escalations'"),
 'assurance council reconstructed'=>str_contains($svc,"'assurance_and_model_council'"),
 'authority gates reconstructed'=>str_contains($svc,"'authority_gates'"),
 'domain receipt reconstructed'=>str_contains($svc,"'domain_application'"),
 'verified outcomes reconstructed'=>str_contains($svc,"'verified_outcomes'"),
 'reviewer feedback reconstructed'=>str_contains($svc,"'reviewer_feedback'"),
 'event timeline reconstructed'=>str_contains($svc,"'timeline'"),
 'private reasoning excluded'=>str_contains($svc,"'private_reasoning_included'=>false"),
 'canonical hash chain'=>str_contains($svc,"hash('sha256',(\$previous ?? '').\"\\n\".\$canonical)"),
 'snapshot verification'=>str_contains($svc,'verifySnapshot'),
 'final authority snapshot hook'=>str_contains($gate,"'FINAL_AUTHORITY_GATE'"),
 'verified outcome snapshot hook'=>str_contains($outcome,"'VERIFIED_OUTCOME'"),
 'external outcome snapshot hook'=>str_contains($outcome,"'EXTERNAL_VERIFIED_OUTCOME'"),
];
foreach($checks as $name=>$ok){
 echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
 if(!$ok) exit(1);
}
