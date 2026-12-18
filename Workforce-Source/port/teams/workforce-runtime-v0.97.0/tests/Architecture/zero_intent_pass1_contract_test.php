<?php

declare(strict_types=1);

$root = dirname(__DIR__, 2);
$failures = [];
$need = static function (bool $condition, string $message) use (&$failures): void { if (! $condition) $failures[] = $message; };

$provider = (string) @file_get_contents($root.'/System/TitanAIWorkforceServiceProvider.php');
$conversation = (string) @file_get_contents($root.'/System/Services/WorkforceConversationService.php');
$resolver = (string) @file_get_contents($root.'/System/Zero/Intent/Services/ZeroIntentResolutionService.php');
$resolution = (string) @file_get_contents($root.'/System/Zero/Intent/ValueObjects/ZeroIntentResolution.php');
$manifest = json_decode((string) @file_get_contents($root.'/extension.manifest.json'), true);

foreach ([
    'System/Zero/Intent/Contracts/ZeroIntentResolverContract.php',
    'System/Zero/Intent/ValueObjects/ZeroIntentRequest.php',
    'System/Zero/Intent/ValueObjects/ZeroIntentNode.php',
    'System/Zero/Intent/ValueObjects/ZeroIntentGraph.php',
    'System/Zero/Intent/ValueObjects/ZeroIntentResolution.php',
    'System/Zero/Intent/Services/ZeroBaselineIntentClassifier.php',
    'System/Zero/Intent/Services/ZeroIntentResolutionService.php',
] as $file) $need(is_file($root.'/'.$file), 'missing '.$file);

$need(str_contains($provider, 'ZeroIntentResolverContract::class'), 'resolver contract not bound');
$need(str_contains($provider, "'titan.zero.intent-resolution'"), 'stable Zero intent service alias missing');
$need(str_contains($conversation, 'ZeroBaselineIntentClassifier'), 'legacy conversation classifier not shared');
$need(! str_contains($resolver, 'createGovernedWorkItem'), 'Zero intent resolution must not create Work Items');
$need(! str_contains($resolver, 'CommandBus'), 'Pass 1 resolver must not dispatch Command Bus actions');
foreach (['resolution_is_non_mutating','requires_fresh_execution_authorization','authority_inherited','execution_authority_granted'] as $token) {
    $need(str_contains($resolution, $token), 'missing safety invariant '.$token);
}
$capabilities = is_array($manifest) ? ($manifest['capabilities'] ?? []) : [];
$need(in_array('titan-workforce.zero-intent-contracts-v1', $capabilities, true), 'zero intent contract capability missing');
$need(in_array('titan-workforce.zero-intent-resolution-v1', $capabilities, true), 'zero intent resolution capability missing');

if ($failures !== []) {
    foreach ($failures as $failure) fwrite(STDERR, "FAIL: {$failure}\n");
    exit(1);
}

echo "PASS: Zero Intent Pass 1 architecture contract\n";
