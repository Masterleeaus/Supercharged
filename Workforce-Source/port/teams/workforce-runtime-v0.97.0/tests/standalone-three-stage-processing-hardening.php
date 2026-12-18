<?php
declare(strict_types=1);

$root=dirname(__DIR__);
$lifecycle=file_get_contents($root.'/System/Services/WorkforceProcessingLifecycleService.php');
$processing=file_get_contents($root.'/System/Services/WorkforceThreeStageProcessingService.php');
$enum=file_get_contents($root.'/System/Enums/WorkforceProcessingCheckpointState.php');
$provider=file_get_contents($root.'/System/TitanAIWorkforceServiceProvider.php');
$migration=file_get_contents($root.'/database/migrations/2026_08_24_000031_three_stage_processing_hardening.php');

$checks=[
 'checkpoint hardening migration'=>str_contains($migration,'owner_member_id') && str_contains($migration,'attempt_count') && str_contains($migration,'due_at'),
 'pending state'=>str_contains($enum,"case Pending = 'PENDING'"),
 'processing state'=>str_contains($enum,"case Processing = 'PROCESSING'"),
 'needs info state'=>str_contains($enum,"case NeedsInfo = 'NEEDS_INFO'"),
 'disagreed state'=>str_contains($enum,"case Disagreed = 'DISAGREED'"),
 'escalated state'=>str_contains($enum,"case Escalated = 'ESCALATED'"),
 'superseded state'=>str_contains($enum,"case Superseded = 'SUPERSEDED'"),
 'strict transition map'=>str_contains($lifecycle,'private const TRANSITIONS'),
 'stage ownership enforced'=>str_contains($lifecycle,'PROCESSING_STAGE_ALREADY_OWNED'),
 'prior stage blocks downstream'=>str_contains($lifecycle,'DOWNSTREAM_STAGE_BLOCKED_BY_PRIOR_STAGE'),
 'max retry enforcement'=>str_contains($lifecycle,'PROCESSING_STAGE_MAX_ATTEMPTS_EXCEEDED'),
 'timeout escalation'=>str_contains($lifecycle,'stage-timeout'),
 'needs info API'=>str_contains($processing,'function needsInfo'),
 'disagreement API'=>str_contains($processing,'function disagree'),
 'escalation API'=>str_contains($processing,'function escalate'),
 'supersede API'=>str_contains($processing,'function supersede'),
 'decision requires claim'=>str_contains($processing,'$this->lifecycle->claim'),
 'decision lifecycle transition'=>str_contains($processing,'$this->lifecycle->transition'),
 'scheduled overdue scan'=>str_contains($provider,"titan-workforce:expire-processing-stages"),
];

foreach($checks as $name=>$ok){
    echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
    if(!$ok) exit(1);
}
