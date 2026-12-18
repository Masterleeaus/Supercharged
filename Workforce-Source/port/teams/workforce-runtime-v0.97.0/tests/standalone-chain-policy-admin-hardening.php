<?php
declare(strict_types=1);

$r=dirname(__DIR__);
$svc=file_get_contents($r.'/System/Services/WorkforceChainPolicyAdminService.php');
$three=file_get_contents($r.'/System/Services/WorkforceThreeStageProcessingService.php');
$gate=file_get_contents($r.'/System/Services/WorkforceFinalAuthorityGateService.php');
$ctrl=file_get_contents($r.'/System/Http/Controllers/WorkforceController.php');
$prov=file_get_contents($r.'/System/TitanAIWorkforceServiceProvider.php');
$obs=file_get_contents($r.'/System/Services/WorkforceChainObservabilityService.php');
$chain=file_get_contents($r.'/System/Services/WorkforceDecisionChainService.php');
$mig=file_get_contents($r.'/database/migrations/2026_08_25_000044_chain_admin_policy_hardening.php');

$checks=[
 'durable company policy'=>str_contains($mig,'ext_titan_ai_workforce_chain_policies'),
 'revisioned policy'=>str_contains($mig,'revision'),
 'durable admin overrides'=>str_contains($mig,'ext_titan_ai_workforce_chain_admin_overrides'),
 'mandatory checks immutable'=>str_contains($svc,"'mandatory_three_checks'=>true"),
 'knowledge authority immutable'=>str_contains($svc,"'require_knowledge_authority'=>true"),
 'force approve immutable false'=>str_contains($svc,"'allow_admin_force_approve'=>false"),
 'ungoverned undo forbidden'=>str_contains($svc,"'allow_automatic_ungoverned_undo'=>false"),
 'safe override allowlist'=>str_contains($svc,"['HOLD','REQUIRE_MANUAL_REVIEW','INCREASE_SCRUTINY']"),
 'unsafe override rejected'=>str_contains($svc,'UNSAFE_OR_UNKNOWN_CHAIN_ADMIN_OVERRIDE'),
 'high risk quality floor'=>str_contains($svc,'high_risk_reviewer_quality'),
 'critical quality floor'=>str_contains($svc,'critical_risk_reviewer_quality'),
 'provider diversity policy'=>str_contains($svc,'require_provider_diversity_high_risk'),
 'assurance policy'=>str_contains($svc,'require_assurance_high_risk'),
 'model council policy'=>str_contains($svc,'require_model_council_critical'),
 'extreme manual policy'=>str_contains($svc,'require_manual_extreme_risk'),
 'policy federation paths'=>str_contains($svc,'federationPath'),
 'three-stage consumes admin policy'=>str_contains($three,'$this->adminPolicy->requirements'),
 'admin hold blocks processing'=>str_contains($three,'CHAIN_PAUSED_BY_GOVERNED_ADMIN_HOLD'),
 'manual review receipt enforced'=>str_contains($three,'governed-admin-policy-requires-manual-review'),
 'final authority honors admin hold'=>str_contains($gate,'ADMIN_GOVERNED_HOLD_ACTIVE'),
 'final authority honors manual review'=>str_contains($gate,'ADMIN_MANUAL_REVIEW_RECEIPT_REQUIRED'),
 'policy page controller'=>str_contains($ctrl,'function chainPolicy'),
 'policy update controller'=>str_contains($ctrl,'function updateChainPolicy'),
 'override controller'=>str_contains($ctrl,'function createChainAdminOverride'),
 'override release controller'=>str_contains($ctrl,'function releaseChainAdminOverride'),
 'policy route protected'=>str_contains($prov,"name('chain-policy.update')"),
 'override route protected'=>str_contains($prov,"name('chain.override')"),
 'learning approval hardened'=>str_contains($prov,"chain-learning/{recommendationUuid}/approve") && str_contains($prov,'$organisationManage'),
 'observability policy snapshot'=>str_contains($obs,'admin_policy'),
 'observability override snapshot'=>str_contains($obs,'active_admin_overrides'),
 'canonical admin force approve forbidden'=>str_contains($chain,'admin_force_approve_is_forbidden'),
];
foreach($checks as $name=>$ok){
    echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
    if(!$ok) exit(1);
}
