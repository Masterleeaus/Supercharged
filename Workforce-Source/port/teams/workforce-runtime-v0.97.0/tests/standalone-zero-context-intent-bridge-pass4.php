<?php

declare(strict_types=1);

$root = dirname(__DIR__);
require_once $root.'/System/Zero/Context/Contracts/ZeroBusinessContextGatewayContract.php';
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

use App\Extensions\TitanAIWorkforce\System\Zero\Context\Contracts\ZeroBusinessContextGatewayContract;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Services\ZeroBaselineIntentClassifier;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Services\ZeroIntentResolutionService;

function expect4b(bool $condition, string $message): void {
    if (! $condition) throw new RuntimeException($message);
}

final class Pass4FakeGateway implements ZeroBusinessContextGatewayContract
{
    public array $plans = [];
    public int $reads = 0;

    public function plan(int $companyId, string $actorId, string $purpose, array $criteria = []): array
    {
        $this->plans[] = compact('companyId', 'actorId', 'purpose', 'criteria');
        return [
            'schema' => 'titan.zero.business-context-plan.v1',
            'company_id' => $companyId,
            'actor_id' => $actorId,
            'purpose' => $purpose,
            'source_count' => 2,
            'routable_source_count' => 2,
            'sources' => [
                ['surface_id' => 'crm.company.search', 'provider' => 'crm', 'routable' => true],
                ['surface_id' => 'onboarding.nexus.benchmarks', 'provider' => 'onboarding-pro', 'routable' => true],
            ],
            'read_only' => true,
            'authority_inherited' => false,
            'execution_authority_granted' => false,
        ];
    }

    public function read(
        int $companyId,
        string $actorId,
        string $surfaceId,
        string $purpose,
        array $filters = [],
        int $limit = 50,
        ?string $requestedProvider = null,
        array $policy = [],
    ): array {
        $this->reads++;
        throw new RuntimeException('Intent resolution must not read provider context in Pass 4.');
    }
}

$gateway = new Pass4FakeGateway();
$resolver = new ZeroIntentResolutionService(
    baseline: new ZeroBaselineIntentClassifier(),
    semanticCatalogue: null,
    capabilityDiscovery: null,
    businessContextGateway: $gateway,
);

$result = $resolver->resolveArray([
    'company_id' => 7,
    'actor_id' => 'owner:42',
    'message' => 'quote Mrs Smith',
    'conversation_id' => 'conv-pass4',
    'trace_id' => 'trace-pass4',
    'correlation_id' => 'corr-pass4',
    'context_hints' => [
        'business_context' => [
            'surface_ids' => ['crm.company.search', 'onboarding.nexus.benchmarks'],
            'purpose' => 'Resolve customer and business benchmark context',
        ],
    ],
]);

expect4b(count($gateway->plans) === 1, 'Pass 4 resolver should request one non-mutating business-context plan.');
expect4b($gateway->reads === 0, 'Pass 4 resolver must not automatically read provider data.');
expect4b(($result['metadata']['business_context_gateway_available'] ?? false) === true, 'Resolver should expose business-context gateway availability.');
expect4b(($result['metadata']['business_context_plan_available'] ?? false) === true, 'Resolver should expose context-plan availability.');
expect4b(($result['metadata']['business_context_sources'] ?? 0) === 2, 'Resolver should expose planned context-source count.');
expect4b(($result['metadata']['business_context_routable_sources'] ?? 0) === 2, 'Resolver should expose routable context-source count.');
expect4b(($result['metadata']['business_context_auto_reads'] ?? -1) === 0, 'Intent resolver should document zero automatic context reads in Pass 4.');
expect4b(($result['intent_graph']['nodes'][0]['metadata']['business_context_plan']['read_only'] ?? false) === true, 'Intent node should carry the read-only context plan.');
expect4b(($result['safety']['execution_authority_granted'] ?? true) === false, 'Context bridge must not change execution authority.');

echo "PASS: Zero context-intent bridge Pass 4 — planning only, explicit actor/purpose, zero automatic reads.\n";
