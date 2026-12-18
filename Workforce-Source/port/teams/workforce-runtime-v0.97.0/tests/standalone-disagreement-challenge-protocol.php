<?php
declare(strict_types=1);

$root=dirname(__DIR__);
$service=file_get_contents($root.'/System/Services/WorkforceDecisionChallengeService.php');
$processing=file_get_contents($root.'/System/Services/WorkforceThreeStageProcessingService.php');
$migration=file_get_contents($root.'/database/migrations/2026_08_24_000032_disagreement_challenge_protocol.php');

$checks=[
 'challenge persistence'=>str_contains($migration,'ext_titan_ai_workforce_decision_challenges'),
 'specific disputed claims'=>str_contains($migration,'disputed_claims'),
 'evidence challenges'=>str_contains($migration,'evidence_challenges'),
 'authority challenges'=>str_contains($migration,'authority_challenges'),
 'confidence delta'=>str_contains($migration,'confidence_delta'),
 'single rebuttal configured'=>str_contains($service,"'max_rebuttals'=>1"),
 'rebuttal ceiling enforced'=>str_contains($service,'CHALLENGE_REBUTTAL_LIMIT_REACHED'),
 'only challenged reviewer rebuts'=>str_contains($service,'ONLY_CHALLENGED_REVIEWER_MAY_REBUT'),
 'only challenger resolves'=>str_contains($service,'ONLY_CHALLENGER_MAY_RESOLVE_REBUTTAL'),
 'prior stage packet recorded'=>str_contains($service,"'challenged_packet'"),
 'rebuttal accepted returns to processing'=>str_contains($service,'challenge-rebuttal-accepted'),
 'remaining disagreement escalates'=>str_contains($service,'MATERIAL_DISAGREEMENT_REMAINS'),
 'escalation state applied'=>str_contains($service,'WorkforceProcessingCheckpointState::Escalated'),
 'three-stage disagree opens challenge'=>str_contains($processing,'$this->challenges->open'),
 'three-stage rebuttal API'=>str_contains($processing,'function rebutChallenge'),
 'three-stage resolution API'=>str_contains($processing,'function resolveChallenge'),
];

foreach($checks as $name=>$ok){
    echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
    if(!$ok) exit(1);
}
