<?php

declare(strict_types=1);

$root = dirname(__DIR__, 2);
$failures = [];
$need = static function (bool $condition, string $message) use (&$failures): void { if (! $condition) $failures[] = $message; };

foreach ([
    'System/Zero/Context/Contracts/ZeroBusinessContextGatewayContract.php',
    'System/Zero/Context/Contracts/ZeroBusinessContextReaderContract.php',
    'System/Zero/Context/Adapters/ZeroWorkforceBusinessContextReader.php',
    'System/Zero/Context/Services/ZeroBusinessContextGateway.php',
] as $file) $need(is_file($root.'/'.$file), 'missing '.$file);

$providerSource = (string) @file_get_contents($root.'/System/TitanAIWorkforceServiceProvider.php');
$resolverSource = (string) @file_get_contents($root.'/System/Zero/Intent/Services/ZeroIntentResolutionService.php');
$manifest = json_decode((string) @file_get_contents($root.'/extension.manifest.json'), true);
$catalog = json_decode((string) @file_get_contents($root.'/resources/workforce/business-context-source-catalog.json'), true);
$profiles = json_decode((string) @file_get_contents($root.'/resources/workforce/context-federation-profiles.json'), true);

foreach ([
    'titan.workforce.context-provider.crm',
    'titan.workforce.context-provider.onboarding-pro',
    'titan.workforce.context-provider.titan-bookings-quotes',
    'titan.workforce.context-provider.titan-ledger',
    'titan.workforce.context-provider.titan-field',
    'titan.workforce.context-provider.titan-people',
    'titan.workforce.context-provider.titan-omnichannel',
    'titan.workforce.context-provider.titan-reach-campaigns',
    'titan.workforce.context-provider.titan-reach-pro',
    'titan.workforce.context-provider.titan-assets',
] as $binding) $need(str_contains($providerSource, $binding), 'missing domain context provider binding '.$binding);

$need(str_contains($providerSource, 'ZeroBusinessContextGatewayContract::class'), 'Zero business context gateway contract not bound');
$need(str_contains($providerSource, "'titan.zero.business-context'"), 'stable titan.zero.business-context alias missing');
$need(str_contains($resolverSource, 'business_context_auto_reads'), 'resolver must disclose that Pass 4 performs no automatic provider reads');
$need(! str_contains($resolverSource, '->read('), 'Pass 4 resolver must not automatically read provider context');

$capabilities = is_array($manifest) ? (array) ($manifest['capabilities'] ?? []) : [];
$authority = is_array($manifest) ? (array) ($manifest['authority'] ?? []) : [];
$need(in_array('titan-workforce.zero-business-context-v1', $capabilities, true), 'Zero business-context capability missing');
$need(($authority['zero_business_context_grants_authority'] ?? true) === false, 'business context must not grant authority');
$need(($authority['zero_business_context_executes_mutations'] ?? true) === false, 'business context must not execute mutations');
$need(($authority['zero_business_context_auto_reads'] ?? true) === false, 'intent resolution must not auto-read context in Pass 4');
$need(($authority['zero_business_context_preserves_domain_truth'] ?? false) === true, 'domain truth preservation invariant missing');

$sources = is_array($catalog) ? (array) ($catalog['sources'] ?? []) : [];
$need(count($sources) === 324, 'Pass 4 must preserve all 324 capability-derived business-context sources');
$byId = [];
foreach ($sources as $source) if (is_array($source)) $byId[(string) ($source['id'] ?? '')] = $source;
$profileRouteIds = [];
foreach ((array) ($profiles['profiles'] ?? []) as $profile) {
    if (! is_array($profile)) continue;
    foreach (array_keys((array) ($profile['routes'] ?? [])) as $surfaceId) $profileRouteIds[(string) $surfaceId] = true;
}
$combinedIds = array_fill_keys(array_keys($byId), true) + $profileRouteIds;
$need(count($combinedIds) === 352, 'Pass 4 unified context index must expose 352 unique read surfaces');
$need(isset($profileRouteIds['reach.pro.campaigns']), 'Pass 4 must include profile-only Reach marketing context');
foreach ([
    'onboarding.nexus.benchmarks',
    'onboarding.nexus.competitors',
    'onboarding.nexus.opportunities',
    'crm.company.search',
    'bookings.availability.read',
    'ledger.cashflow_forecast',
    'tool:field.schedule.read',
    'people.worker.read',
    'omnichannel.customer-context.read',
    'assets.customer_assets.read',
] as $surface) $need(isset($byId[$surface]), 'required business context source missing '.$surface);

if ($failures !== []) {
    foreach ($failures as $failure) fwrite(STDERR, "FAIL: {$failure}\n");
    exit(1);
}

echo "PASS: Pass 4 architecture contract — unified read-only Zero business context across NEXUS and authoritative business domains.\n";
