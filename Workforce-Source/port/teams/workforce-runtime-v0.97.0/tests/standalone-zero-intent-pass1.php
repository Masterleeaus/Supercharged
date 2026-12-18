<?php

declare(strict_types=1);

$root = dirname(__DIR__);

foreach ([
    'System/Zero/Intent/Enums/ZeroInputModality.php',
    'System/Zero/Intent/Enums/ZeroIntentResolutionStatus.php',
    'System/Zero/Intent/Enums/ZeroIntentConfidenceBand.php',
    'System/Zero/Intent/ValueObjects/ZeroIntentRequest.php',
    'System/Zero/Intent/ValueObjects/ZeroIntentNode.php',
    'System/Zero/Intent/ValueObjects/ZeroIntentGraph.php',
    'System/Zero/Intent/ValueObjects/ZeroIntentResolution.php',
    'System/Zero/Intent/Contracts/ZeroIntentResolverContract.php',
    'System/Zero/Intent/Services/ZeroBaselineIntentClassifier.php',
    'System/Zero/Intent/Services/ZeroIntentResolutionService.php',
] as $relative) require_once $root.'/'.$relative;

use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Enums\ZeroIntentConfidenceBand;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Enums\ZeroIntentResolutionStatus;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Services\ZeroBaselineIntentClassifier;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Services\ZeroIntentResolutionService;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\ValueObjects\ZeroIntentRequest;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\ValueObjects\ZeroIntentNode;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\ValueObjects\ZeroIntentGraph;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\ValueObjects\ZeroIntentResolution;

$fail = static function (string $message): never {
    fwrite(STDERR, "FAIL: {$message}\n");
    exit(1);
};

$request = ZeroIntentRequest::fromArray([
    'company_id' => 47,
    'actor_id' => 9,
    'actor_type' => 'owner',
    'conversation_id' => 'conv-test',
    'trace_id' => 'trace-test',
    'correlation_id' => 'corr-test',
    'modality' => 'voice',
    'message' => 'Ask operations manager to review tomorrow schedule',
    'history' => [['role'=>'user','content'=>'hello']],
    'context_hints' => ['surface'=>'zero'],
    'authority_context' => ['role'=>'owner'],
]);

if ($request->companyId !== 47) $fail('company boundary not preserved');
if ($request->modality->value !== 'voice') $fail('modality not preserved');

$classifier = new ZeroBaselineIntentClassifier();
$known = $classifier->classify($request->message);
if (($known['intent'] ?? null) !== 'create_governed_work_item') $fail('legacy command intent changed');
if (($known['entities']['target'] ?? null) !== 'operations manager') $fail('target extraction failed');
if (($known['mutated'] ?? null) !== false) $fail('baseline classification must be non-mutating');

$resolver = new ZeroIntentResolutionService($classifier);
$result = $resolver->resolve($request)->toArray();
if (($result['schema'] ?? null) !== 'titan.zero.intent-resolution.v1') $fail('canonical schema missing');
if (($result['status'] ?? null) !== ZeroIntentResolutionStatus::RESOLVED->value) $fail('known intent not resolved');
if (($result['intent_graph']['node_count'] ?? null) !== 1) $fail('baseline graph should contain one node');
if (($result['intent_graph']['nodes'][0]['intent'] ?? null) !== 'create_governed_work_item') $fail('intent graph mismatch');
if (($result['readiness']['execution_ready'] ?? null) !== false) $fail('Pass 1 must not be execution ready');
if (($result['safety']['authority_inherited'] ?? null) !== false) $fail('authority must not be inherited');
if (($result['safety']['execution_authority_granted'] ?? null) !== false) $fail('execution authority must not be granted');
if (($result['safety']['resolution_is_non_mutating'] ?? null) !== true) $fail('resolution must be non-mutating');
if (($result['intent_graph']['nodes'][0]['confidence_band'] ?? null) !== ZeroIntentConfidenceBand::HIGH->value) $fail('confidence band mismatch');

$unknown = $resolver->resolve(ZeroIntentRequest::fromArray([
    'company_id' => 47,
    'message' => 'Quote Mrs Smith the usual rate and schedule her Thursday if she approves',
]))->toArray();
if (($unknown['status'] ?? null) !== ZeroIntentResolutionStatus::CLARIFICATION_REQUIRED->value) $fail('unknown compound request must fail closed in Pass 1');
if (($unknown['readiness']['capability_discovery_complete'] ?? null) !== false) $fail('capability discovery must remain deferred');
if (empty($unknown['clarifying_questions'])) $fail('unknown request must expose clarification path');


$cycleRejected = false;
try {
    new ZeroIntentGraph('cycle-test', [
        new ZeroIntentNode('a', 'first', 0.8, 'test', dependsOn: ['b']),
        new ZeroIntentNode('b', 'second', 0.8, 'test', dependsOn: ['a']),
    ]);
} catch (InvalidArgumentException) { $cycleRejected = true; }
if (! $cycleRejected) $fail('intent graph cycles must be rejected');

$unsafeReadinessRejected = false;
try {
    new ZeroIntentResolution(
        request: $request,
        graph: new ZeroIntentGraph('ready-test', [new ZeroIntentNode('a', 'first', 0.8, 'test')]),
        status: ZeroIntentResolutionStatus::RESOLVED,
        executionReady: true,
    );
} catch (InvalidArgumentException) { $unsafeReadinessRejected = true; }
if (! $unsafeReadinessRejected) $fail('execution readiness must require discovery, validation and governance');

$generated = ZeroIntentRequest::fromArray(['company_id'=>47,'message'=>'hello']);
if (!str_starts_with($generated->conversationId, 'conv:')) $fail('conversation ID generation missing');
if (!str_starts_with($generated->traceId, 'trace:')) $fail('trace ID generation missing');
if (!str_starts_with($generated->correlationId, 'corr:')) $fail('correlation ID generation missing');

echo "PASS: Zero Intent Pass 1 canonical contracts\n";
