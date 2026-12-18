<?php
declare(strict_types=1);

$root=dirname(__DIR__);
$gate=file_get_contents($root.'/System/Services/WorkforceFinalAuthorityGateService.php');
$exec=file_get_contents($root.'/System/Services/WorkforceExecutionService.php');
$migration=file_get_contents($root.'/database/migrations/2026_08_24_000035_final_authority_gate.php');

$checks=[
 'final authority persistence'=>str_contains($migration,'ext_titan_ai_workforce_final_authority_gates'),
 'organisational approval persisted'=>str_contains($migration,'organisationally_approved'),
 'governance result persisted'=>str_contains($migration,'governance_result'),
 'risk result persisted'=>str_contains($migration,'risk_result'),
 'autonomy result persisted'=>str_contains($migration,'autonomy_result'),
 'chain approval is prerequisite'=>str_contains($gate,'assertAuthorityReady($task,$processingId)'),
 'governance hard gate'=>str_contains($gate,'GOVERNANCE_DENIED_OR_INCOMPLETE'),
 'risk hard gate'=>str_contains($gate,'RISK_GATE_DENIED_OR_UNAVAILABLE'),
 'autonomy hard gate'=>str_contains($gate,'AUTONOMY_GATE_DENIED_OR_HANDSHAKE_INCOMPLETE'),
 'negotiated autonomy levels'=>str_contains($gate,"['manual','assist','semi','auto','predictive']"),
 'three party elevated autonomy handshake'=>str_contains($gate,"['platform_approved','user_accepted','ai_accepted']"),
 'processing precedes final authority'=>strpos($exec,'$this->processing->isApproved') < strpos($exec,'$this->finalAuthority->evaluate'),
 'authority blocked after organisational approval'=>str_contains($exec,'authority.final_gate_denied'),
 'interaction occurs after final gate'=>strpos($exec,'$this->finalAuthority->evaluate') < strpos($exec,'prepareInteraction'),
 'intent lock occurs after final gate'=>strpos($exec,'$this->finalAuthority->evaluate') < strpos($exec,'$this->intents->lock'),
 'command dispatch occurs after final gate'=>strpos($exec,'$this->finalAuthority->evaluate') < strpos($exec,'$this->governance->command'),
];
foreach($checks as $name=>$ok){
 echo ($ok?'PASS ':'FAIL ').$name.PHP_EOL;
 if(!$ok) exit(1);
}
