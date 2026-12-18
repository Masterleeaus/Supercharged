<?php

declare(strict_types=1);

$root = dirname(__DIR__);

$required = [
    'System/Zero/Capability/Contracts/ZeroCapabilityDiscoveryContract.php',
    'System/Zero/Capability/Contracts/ZeroCapabilitySimilarityScorerContract.php',
    'System/Zero/Capability/Services/ZeroDeterministicCapabilitySimilarityScorer.php',
    'System/Zero/Capability/Services/ZeroCapabilityDiscoveryService.php',
];
foreach ($required as $relative) {
    if (! is_file($root.'/'.$relative)) {
        throw new RuntimeException('Pass 3 production file missing: '.$relative);
    }
}

require_once $root.'/System/Zero/Capability/Contracts/ZeroSemanticCapabilityCatalogueContract.php';
require_once $root.'/System/Zero/Capability/Contracts/ZeroCapabilityDiscoveryContract.php';
require_once $root.'/System/Zero/Capability/Contracts/ZeroCapabilitySimilarityScorerContract.php';
require_once $root.'/System/Zero/Capability/Services/ZeroSemanticCapabilityCatalogue.php';
require_once $root.'/System/Zero/Capability/Services/ZeroDeterministicCapabilitySimilarityScorer.php';
require_once $root.'/System/Zero/Capability/Services/ZeroCapabilityDiscoveryService.php';

use App\Extensions\TitanAIWorkforce\System\Zero\Capability\Services\ZeroCapabilityDiscoveryService;
use App\Extensions\TitanAIWorkforce\System\Zero\Capability\Services\ZeroDeterministicCapabilitySimilarityScorer;
use App\Extensions\TitanAIWorkforce\System\Zero\Capability\Services\ZeroSemanticCapabilityCatalogue;

function expect3(bool $condition, string $message): void {
    if (! $condition) throw new RuntimeException($message);
}

$service = new ZeroCapabilityDiscoveryService(
    new ZeroSemanticCapabilityCatalogue(),
    new ZeroDeterministicCapabilitySimilarityScorer(),
);

$quote = $service->discover('create a quote for Mrs Smith', ['limit' => 8, 'threshold' => 0.12]);
expect3(($quote['schema'] ?? null) === 'titan.zero.capability-discovery.v1', 'Pass 3 discovery schema mismatch.');
expect3(($quote['query'] ?? null) === 'create a quote for Mrs Smith', 'Discovery must preserve the source query.');
expect3(($quote['safety']['discovery_grants_authority'] ?? true) === false, 'Discovery may never grant authority.');
expect3(($quote['safety']['discovery_executes_commands'] ?? true) === false, 'Discovery may never execute commands.');
expect3(($quote['safety']['provider_availability_assumed'] ?? true) === false, 'Discovery may not assume provider availability.');
expect3(($quote['candidates'][0]['id'] ?? null) === 'crm.quote.create', 'Create quote should rank crm.quote.create first.');
expect3(($quote['candidates'][0]['score'] ?? 0) > 0.60, 'Exact create quote semantics should score strongly.');

$estimate = $service->discover('give Mrs Smith an estimate', ['limit' => 10, 'threshold' => 0.08]);
$estimateIds = array_column($estimate['candidates'], 'id');
expect3(in_array('crm.estimate.create', $estimateIds, true), 'Estimate language should discover estimate creation.');
expect3(in_array('crm.quote.create', $estimateIds, true), 'Estimate language should also discover quote creation through synonym expansion.');

$availability = $service->discover('find someone free next Thursday', [
    'limit' => 6,
    'threshold' => 0.05,
    'providers' => ['titan-bookings-quotes'],
    'modes' => ['read'],
    'authoritative_only' => true,
]);
expect3(($availability['candidates'][0]['id'] ?? null) === 'bookings.availability.read', 'Free/available language should rank bookings availability first.');
foreach ($availability['candidates'] as $candidate) {
    expect3(($candidate['provider'] ?? null) === 'titan-bookings-quotes', 'Provider filter must be fail-closed.');
    expect3(($candidate['mode'] ?? null) === 'read', 'Mode filter must be fail-closed.');
    expect3(($candidate['authority'] ?? null) === 'authoritative', 'Authoritative-only filter must be fail-closed.');
}

$filtered = $service->discover('record payment', [
    'limit' => 10,
    'threshold' => 0.05,
    'exclude_providers' => ['crm'],
    'available_capability_ids' => ['financial.calculate.payment.settlement.cost'],
]);
expect3(count($filtered['candidates']) === 1, 'Explicit available capability IDs should restrict discovery candidates.');
expect3(($filtered['candidates'][0]['id'] ?? null) === 'financial.calculate.payment.settlement.cost', 'Availability restriction selected the wrong capability.');

$empty = $service->discover('   ', []);
expect3(($empty['candidates'] ?? null) === [], 'Blank query should return no candidates.');
expect3(($empty['complete'] ?? true) === false, 'Blank query discovery should not claim completeness.');

$first = $service->discover('create invoice', ['limit' => 5, 'threshold' => 0.05]);
$second = $service->discover('create invoice', ['limit' => 5, 'threshold' => 0.05]);
expect3(array_column($first['candidates'], 'id') === array_column($second['candidates'], 'id'), 'Discovery ranking must be deterministic.');

$top = $first['candidates'][0] ?? [];
expect3(isset($top['matched_signals']) && is_array($top['matched_signals']), 'Candidates should explain their ranking signals.');
expect3(($top['execution_authority_granted'] ?? true) === false, 'Candidate metadata must not grant execution authority.');
expect3(($top['provider_availability_confirmed'] ?? true) === false, 'Candidate metadata must not invent live provider availability.');

echo "PASS: Zero capability discovery Pass 3 — deterministic semantic ranking, filters, and fail-closed safety.\n";
