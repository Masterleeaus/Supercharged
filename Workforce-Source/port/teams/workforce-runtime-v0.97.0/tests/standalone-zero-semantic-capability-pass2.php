<?php

declare(strict_types=1);

$root = dirname(__DIR__);
require_once $root.'/System/Zero/Capability/Contracts/ZeroSemanticCapabilityCatalogueContract.php';
require_once $root.'/System/Zero/Capability/Services/ZeroSemanticCapabilityCatalogue.php';
require_once $root.'/System/Zero/Intent/Contracts/ZeroIntentResolverContract.php';
require_once $root.'/System/Zero/Intent/Enums/ZeroInputModality.php';
require_once $root.'/System/Zero/Intent/Enums/ZeroIntentConfidenceBand.php';
require_once $root.'/System/Zero/Intent/Enums/ZeroIntentResolutionStatus.php';
require_once $root.'/System/Zero/Intent/ValueObjects/ZeroIntentRequest.php';
require_once $root.'/System/Zero/Intent/ValueObjects/ZeroIntentNode.php';
require_once $root.'/System/Zero/Intent/ValueObjects/ZeroIntentGraph.php';
require_once $root.'/System/Zero/Intent/ValueObjects/ZeroIntentResolution.php';
require_once $root.'/System/Zero/Intent/Services/ZeroBaselineIntentClassifier.php';
require_once $root.'/System/Zero/Intent/Services/ZeroIntentResolutionService.php';

use App\Extensions\TitanAIWorkforce\System\Zero\Capability\Services\ZeroSemanticCapabilityCatalogue;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Services\ZeroBaselineIntentClassifier;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Services\ZeroIntentResolutionService;

function expect2(bool $condition, string $message): void {
    if (! $condition) throw new RuntimeException($message);
}

$catalogue = new ZeroSemanticCapabilityCatalogue();
$coverage = $catalogue->coverage();
expect2(($coverage['capabilities'] ?? null) === 1129, 'Pass 2 must cover all 1,129 capabilities.');
expect2(($coverage['unique_capability_ids'] ?? null) === 1129, 'Pass 2 capability IDs must be unique.');
expect2(($coverage['providers'] ?? null) === 38, 'Pass 2 must cover all 38 providers.');
expect2(($coverage['with_description'] ?? null) === 1129, 'Every capability must have semantic description.');
expect2(($coverage['with_search_document'] ?? null) === 1129, 'Every capability must have search document.');
expect2(($coverage['parameter_schema_unknown'] ?? null) === 1129, 'Unknown provider parameter schemas must remain explicit, not invented.');

$capabilities = $catalogue->capabilities();
expect2(count($capabilities) === 1129, 'Semantic catalogue capability count mismatch.');
foreach ($capabilities as $capability) {
    expect2(trim((string) ($capability['title'] ?? '')) !== '', 'Missing semantic title.');
    expect2(trim((string) ($capability['description'] ?? '')) !== '', 'Missing semantic description.');
    expect2(trim((string) ($capability['search_document'] ?? '')) !== '', 'Missing semantic search document.');
    expect2(($capability['provenance']['semantic_metadata_authoritative'] ?? true) === false, 'Semantic metadata must never claim provider authority.');
    expect2(($capability['provenance']['catalogue_grants_authority'] ?? true) === false, 'Semantic catalogue must not grant authority.');
    expect2(($capability['provenance']['catalogue_can_execute'] ?? true) === false, 'Semantic catalogue must not execute.');
}

$quote = $catalogue->capability('bookings.quotes.prepare');
if ($quote !== null) {
    $joined = strtolower(implode(' ', (array) ($quote['aliases'] ?? [])));
    expect2(str_contains($joined, 'quote') || str_contains($joined, 'estimate'), 'Quote capability should expose quote/estimate semantics.');
}

$crm = $catalogue->providerCapabilities('crm');
expect2(count($crm) === 380, 'CRM semantic coverage must remain 380 capabilities.');

$resolver = new ZeroIntentResolutionService(new ZeroBaselineIntentClassifier(), $catalogue);
$result = $resolver->resolveArray([
    'company_id' => 1,
    'message' => 'hello there',
    'conversation_id' => 'conv-pass2',
    'trace_id' => 'trace-pass2',
    'correlation_id' => 'corr-pass2',
]);
expect2(($result['metadata']['semantic_capability_catalogue_available'] ?? false) === true, 'Resolver should expose semantic catalogue availability.');
expect2(($result['metadata']['semantic_capability_count'] ?? 0) === 1129, 'Resolver should expose 1,129 semantic capabilities.');
expect2(($result['readiness']['capability_discovery_complete'] ?? true) === false, 'Pass 2 must not falsely mark discovery complete.');
expect2(($result['safety']['execution_authority_granted'] ?? true) === false, 'Pass 2 must not grant execution authority.');

echo "PASS: Zero semantic capability catalogue Pass 2 — 1129/1129 capabilities covered, non-authoritative, no invented schemas.\n";
