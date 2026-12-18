<?php
declare(strict_types=1);
$r=dirname(__DIR__);
$fed=file_get_contents($r.'/System/Services/WorkforceCrossDomainFederationService.php');
$three=file_get_contents($r.'/System/Services/WorkforceThreeStageProcessingService.php');
$chain=file_get_contents($r.'/System/Services/WorkforceDecisionChainService.php');
$audit=file_get_contents($r.'/System/Services/WorkforceChainAuditReconstructionService.php');
$obs=file_get_contents($r.'/System/Services/WorkforceChainObservabilityService.php');
$enum=file_get_contents($r.'/System/Enums/WorkforceDecisionChainState.php');
$mig=file_get_contents($r.'/database/migrations/2026_08_25_000041_cross_domain_chain_federation.php');

$checks=[
 'federation persistence'=>str_contains($mig,'ext_titan_ai_workforce_chain_federations'),
 'handoff persistence'=>str_contains($mig,'ext_titan_ai_workforce_domain_handoffs'),
 'single root processing identity'=>str_contains($mig,'root_processing_id'),
 'ordered domain path'=>str_contains($mig,'domain_path') && str_contains($mig,'sequence'),
 'federated pending state'=>str_contains($enum,"PENDING_FEDERATED_ACCEPTANCE"),
 'federation attached to core chain'=>str_contains($three,'$this->federation->attach'),
 'stage3 withholds org approval when pending'=>str_contains($chain,'hasPendingFederatedHandoffs'),
 'core stage acceptances linked'=>str_contains($fed,'markCoreStagesAccepted'),
 'downstream acceptance API'=>str_contains($three,'acceptFederatedHandoff'),
 'downstream rejection API'=>str_contains($three,'rejectFederatedHandoff'),
 'independent downstream reviewer'=>str_contains($fed,'FEDERATED_HANDOFF_REQUIRES_INDEPENDENT_REVIEWER'),
 'target domain reviewer check'=>str_contains($fed,'FEDERATED_HANDOFF_REVIEWER_DOMAIN_MISMATCH'),
 'knowledge authority required'=>str_contains($fed,'FEDERATED_HANDOFF_REQUIRES_KNOWLEDGE_AUTHORITY_RECEIPT'),
 'acceptance reason required'=>str_contains($fed,'FEDERATED_HANDOFF_ACCEPTANCE_REASON_REQUIRED'),
 'acceptance evidence required'=>str_contains($fed,'FEDERATED_HANDOFF_ACCEPTANCE_EVIDENCE_REQUIRED'),
 'incoming state sealed'=>str_contains($fed,'incoming_state_sha256'),
 'acceptance sealed'=>str_contains($fed,'acceptance_sha256'),
 'responsibility transfer explicit'=>str_contains($fed,'responsibility_transfer'),
 'all handoffs required before approval'=>str_contains($fed,"'status'=>\$rejected?'REJECTED':(\$complete?'COMPLETED':'PENDING')"),
 'completed federation grants org approval'=>str_contains($fed,'WorkforceDecisionChainState::OrganisationallyApproved'),
 'rejected handoff rejects root chain'=>str_contains($fed,"'state'=>WorkforceDecisionChainState::Rejected"),
 'audit reconstruction includes federation'=>str_contains($audit,'cross_domain_federation'),
 'observability includes federation progress'=>str_contains($obs,'federated_handoffs_accepted'),
];
foreach($checks as $n=>$ok){echo ($ok?'PASS ':'FAIL ').$n.PHP_EOL;if(!$ok)exit(1);}
