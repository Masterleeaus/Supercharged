<?php

declare(strict_types=1);

$root = dirname(__DIR__, 2);

require_once $root.'/System/Zero/Capability/Contracts/ZeroSemanticCapabilityCatalogueContract.php';
require_once $root.'/System/Zero/Capability/Contracts/ZeroCapabilityDiscoveryContract.php';
require_once $root.'/System/Zero/Capability/Contracts/ZeroCapabilitySimilarityScorerContract.php';
require_once $root.'/System/Zero/Capability/Services/ZeroSemanticCapabilityCatalogue.php';
require_once $root.'/System/Zero/Capability/Services/ZeroDeterministicCapabilitySimilarityScorer.php';
require_once $root.'/System/Zero/Capability/Services/ZeroCapabilityDiscoveryService.php';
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

use App\Extensions\TitanAIWorkforce\System\Zero\Capability\Services\ZeroCapabilityDiscoveryService;
use App\Extensions\TitanAIWorkforce\System\Zero\Capability\Services\ZeroDeterministicCapabilitySimilarityScorer;
use App\Extensions\TitanAIWorkforce\System\Zero\Capability\Services\ZeroSemanticCapabilityCatalogue;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Services\ZeroBaselineIntentClassifier;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Services\ZeroIntentResolutionService;

$fail = static function (string $message): never { throw new RuntimeException($message); };


$manifest = json_decode((string) file_get_contents($root.'/extension.manifest.json'), true, 512, JSON_THROW_ON_ERROR);
if (! in_array('titan-workforce.zero-capability-discovery-v1', (array) ($manifest['capabilities'] ?? []), true)) $fail('Extension manifest must declare Zero capability discovery.');
if (($manifest['authority']['zero_capability_discovery_grants_authority'] ?? true) !== false) $fail('Manifest must state discovery cannot grant authority.');
if (($manifest['authority']['zero_capability_discovery_executes_mutations'] ?? true) !== false) $fail('Manifest must state discovery cannot execute mutations.');

$providerSource = (string) file_get_contents($root.'/System/TitanAIWorkforceServiceProvider.php');
if (! str_contains($providerSource, 'ZeroCapabilityDiscoveryContract')) $fail('Service provider must bind Zero capability discovery contract.');
if (! str_contains($providerSource, 'ZeroCapabilitySimilarityScorerContract')) $fail('Service provider must bind pluggable similarity scorer contract.');
if (! str_contains($providerSource, "'titan.zero.capability-discovery'")) $fail('Service provider must expose canonical capability-discovery service key.');

$reflection = new ReflectionMethod(ZeroIntentResolutionService::class, '__construct');
if ($reflection->getNumberOfParameters() < 3) $fail('Pass 3 resolver must accept capability discovery as a distinct dependency.');

$catalogue = new ZeroSemanticCapabilityCatalogue();
$discovery = new ZeroCapabilityDiscoveryService($catalogue, new ZeroDeterministicCapabilitySimilarityScorer());
$resolver = new ZeroIntentResolutionService(new ZeroBaselineIntentClassifier(), $catalogue, $discovery);
$result = $resolver->resolveArray([
    'company_id' => 1,
    'message' => 'create a quote for Mrs Smith',
    'conversation_id' => 'conv-pass3',
    'trace_id' => 'trace-pass3',
    'correlation_id' => 'corr-pass3',
    'context_hints' => [
        'capability_discovery' => [
            'limit' => 5,
            'threshold' => 0.10,
            'authoritative_only' => true,
        ],
    ],
]);

if (($result['readiness']['capability_discovery_complete'] ?? false) !== true) $fail('Resolver must mark discovery complete when ranked candidates exist.');
$candidates = $result['intent_graph']['nodes'][0]['metadata']['capability_candidates'] ?? [];
if (! is_array($candidates) || ($candidates[0]['id'] ?? null) !== 'crm.quote.create') $fail('Resolver must attach ranked capability candidates to the intent node.');
if (($result['readiness']['parameters_validated'] ?? true) !== false) $fail('Pass 3 must not claim parameter validation.');
if (($result['readiness']['governance_checked'] ?? true) !== false) $fail('Pass 3 must not claim governance preflight.');
if (($result['safety']['execution_authority_granted'] ?? true) !== false) $fail('Pass 3 discovery must not grant execution authority.');
if (($result['metadata']['capability_discovery_engine'] ?? null) !== 'zero-capability-discovery-v1') $fail('Resolver must disclose the Pass 3 discovery engine.');

echo "PASS: Pass 3 resolver integration exposes ranked capability candidates without crossing later gates.\n";
