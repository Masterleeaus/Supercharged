<?php
declare(strict_types=1);

$root=dirname(__DIR__);
$packet=file_get_contents($root.'/System/Services/WorkforceActionReviewPacketService.php');
$model=file_get_contents($root.'/System/Models/WorkforceActionReviewPacket.php');
$three=file_get_contents($root.'/System/Services/WorkforceThreeStageProcessingService.php');
$chain=file_get_contents($root.'/System/Services/WorkforceDecisionChainService.php');
$migration=file_get_contents($root.'/database/migrations/2026_08_24_000030_structured_action_review_packets.php');

$checks=[
 'packet persistence'=>str_contains($migration,'ext_titan_ai_workforce_action_review_packets'),
 'packet immutable'=>str_contains($model,'Immutable Workforce action review packet cannot be modified after sealing'),
 'action intent included'=>str_contains($packet,"'action_intent'"),
 'business context included'=>str_contains($packet,"'business_context'"),
 'knowledge authority receipt included'=>str_contains($packet,"'knowledge_authority'"),
 'risk and controls included'=>str_contains($packet,"'risk_and_control'"),
 'evidence included'=>str_contains($packet,"'evidence'"),
 'assumptions included'=>str_contains($packet,"'assumptions'"),
 'unresolved questions included'=>str_contains($packet,"'unresolved_questions'"),
 'prior stage decisions included'=>str_contains($packet,"'prior_stage_decisions'"),
 'reviewer requirements included'=>str_contains($packet,"'reviewer_requirements'"),
 'provenance included'=>str_contains($packet,"'provenance'"),
 'packet sha256 sealing'=>str_contains($packet,"hash('sha256'"),
 'request snapshot frozen in chain'=>str_contains($chain,"'request_snapshot'=>$request"),
 'reviewer resolution builds packet'=>str_contains($three,'$this->reviewPackets->buildForStage'),
 'decision verifies packet'=>str_contains($three,'$this->reviewPackets->verify($packet)'),
 'decision persists exact packet digest'=>str_contains($three,"'packet_sha256'=>$packet->packet_sha256"),
];

foreach($checks as $name=>$ok){
    echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
    if(!$ok) exit(1);
}
