<?php

declare(strict_types=1);
$root=dirname(__DIR__,2);
$fail=static function(string $m):never{fwrite(STDERR,"FAIL: $m\n");exit(1);};
$required=[
'System/Zero/Conversation/Contracts/ZeroConversationContextStoreContract.php',
'System/Zero/Conversation/ValueObjects/ZeroConversationContext.php',
'System/Zero/Conversation/Services/ZeroInMemoryConversationContextStore.php',
'System/Zero/Conversation/Services/ZeroConversationContextService.php'];
foreach($required as $r) if(!is_file($root.'/'.$r)) $fail('missing '.$r);
$service=file_get_contents($root.'/System/Zero/Conversation/Services/ZeroConversationContextService.php');
foreach(['recordTurn','rememberEntity','setActiveObject','setPendingClarification','setPendingApproval','rememberAssumption','recordOutcome','resolveReference'] as $needle) if(!str_contains($service,$needle)) $fail('missing context behavior '.$needle);
$vo=file_get_contents($root.'/System/Zero/Conversation/ValueObjects/ZeroConversationContext.php');
foreach(["'grants_authority'=>false","'executes_mutations'=>false","'business_truth_authority'=>false"] as $needle) if(!str_contains($vo,$needle)) $fail('missing safety invariant '.$needle);
$resolver=file_get_contents($root.'/System/Zero/Intent/Services/ZeroIntentResolutionService.php');
if(!str_contains($resolver,'ZeroConversationContextService')) $fail('intent resolver not bridged to conversation context');
$provider=file_get_contents($root.'/System/TitanAIWorkforceServiceProvider.php');
if(!str_contains($provider,"'titan.zero.conversation-context'")) $fail('conversation context container alias missing');
echo "PASS: Zero Conversation Context Pass 6 architecture contract\n";
