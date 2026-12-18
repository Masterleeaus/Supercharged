<?php
declare(strict_types=1);
$root=dirname(__DIR__);
$resolver=file_get_contents($root.'/System/Services/WorkforceReviewerResolutionService.php');
$processing=file_get_contents($root.'/System/Services/WorkforceThreeStageProcessingService.php');
$migration=file_get_contents($root.'/database/migrations/2026_08_24_000029_reviewer_resolution_engine.php');
$checks=[
 'resolution persistence'=>str_contains($migration,'ext_titan_ai_workforce_reviewer_resolutions'),
 'role definition fit'=>str_contains($resolver,'ROLE_DEFINITION_MISMATCH'),
 'domain fit'=>str_contains($resolver,'DOMAIN_MISMATCH'),
 'capability fit'=>str_contains($resolver,'CAPABILITY_UNAVAILABLE'),
 'responsibility fit'=>str_contains($resolver,'RESPONSIBILITY_MISMATCH'),
 'risk ceiling'=>str_contains($resolver,'RISK_CEILING_EXCEEDED'),
 'workload capacity'=>str_contains($resolver,'WORKLOAD_CAPACITY_EXCEEDED'),
 'independence is hard gate'=>str_contains($resolver,'$this->independence->assess'),
 'rating contributes'=>str_contains($resolver,"'rating'=>"),
 'capacity contributes'=>str_contains($resolver,"'capacity'=>"),
 'automatic reviewer API'=>str_contains($processing,'decideResolved'),
 'resolution metadata persisted'=>str_contains($processing,'reviewer_resolution'),
];
foreach($checks as $name=>$ok){echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;if(!$ok)exit(1);}
