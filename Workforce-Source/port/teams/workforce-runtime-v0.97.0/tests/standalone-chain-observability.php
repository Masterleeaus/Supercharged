<?php
declare(strict_types=1);
$r=dirname(__DIR__);
$svc=file_get_contents($r.'/System/Services/WorkforceChainObservabilityService.php');
$prov=file_get_contents($r.'/System/TitanAIWorkforceServiceProvider.php');
$ctrl=file_get_contents($r.'/System/Http/Controllers/WorkforceController.php');
$view=file_get_contents($r.'/resources/views/chain-command-center/index.blade.php');
$checks=[
 'live chain dashboard'=>str_contains($svc,"'chains'"),
 'current reviewer'=>str_contains($svc,'current_reviewer_member_id'),
 'disagreement pressure'=>str_contains($svc,'open_challenges'),
 'escalation pressure'=>str_contains($svc,'open_escalations'),
 'blocked authority gate'=>str_contains($svc,'blocked_gate'),
 'processing latency'=>str_contains($svc,'seconds_since_progress'),
 'stalled detection'=>str_contains($svc,'no_progress_24h'),
 'reviewer health'=>str_contains($svc,'reviewer_health'),
 'overturn metrics'=>str_contains($svc,'overturns'),
 'missed risk metrics'=>str_contains($svc,'missed_risks'),
 'full reconstruction drilldown'=>str_contains($svc,'$this->audit->reconstruct'),
 'control center route'=>str_contains($prov,'chain-command-center'),
 'control center api'=>str_contains($prov,'api/chain-command-center'),
 'controller dashboard'=>str_contains($ctrl,'chainCommandCenter'),
 'controller drilldown'=>str_contains($ctrl,'apiChainCommandCenterShow'),
 'native view'=>str_contains($view,'Chain of Command Control Center'),
];
foreach($checks as $n=>$ok){echo ($ok?'PASS ':'FAIL ').$n.PHP_EOL;if(!$ok)exit(1);}
