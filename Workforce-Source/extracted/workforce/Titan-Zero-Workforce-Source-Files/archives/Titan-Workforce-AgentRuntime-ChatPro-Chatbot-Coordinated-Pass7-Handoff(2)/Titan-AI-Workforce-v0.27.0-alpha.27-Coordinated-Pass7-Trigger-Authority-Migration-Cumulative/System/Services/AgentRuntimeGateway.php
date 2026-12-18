<?php

declare(strict_types=1);

namespace App\Extensions\TitanAIWorkforce\System\Services;

use App\Extensions\TitanAIWorkforce\System\Adapters\LegacyTitanAIRuntimeAdapter;
use App\Extensions\TitanAIWorkforce\System\Contracts\AgentRuntimeContract;
use App\Extensions\TitanAIWorkforce\System\Runtime\RuntimeFailure;
use App\Extensions\TitanAIWorkforce\System\Runtime\RuntimeRequest;
use App\Extensions\TitanAIWorkforce\System\Runtime\RuntimeResponse;
use Illuminate\Contracts\Container\Container;
use Throwable;

/**
 * Late-bound cross-extension gateway. Workforce never imports Agent Runtime
 * implementation classes; it speaks only the titan.agent-runtime/1 wire format.
 */
final class AgentRuntimeGateway implements AgentRuntimeContract
{
    private const TRANSPORT = 'titan.agent-runtime.transport/1';
    private const LEGACY_RUNTIME = 'App\\Extensions\\TitanAI\\System\\TitanAI\\Contracts\\TitanAIRuntimeContract';

    public function __construct(
        private readonly Container $container,
        private readonly FailClosedAgentRuntime $failClosed,
    ) {}

    public function execute(RuntimeRequest $request): RuntimeResponse
    {
        if ($this->container->bound(self::TRANSPORT)) {
            try {
                $transport = $this->container->make(self::TRANSPORT);
                if (! is_object($transport) || ! method_exists($transport, 'execute')) {
                    throw new \RuntimeException('Registered Titan Agent Runtime transport is invalid.');
                }
                $payload = $transport->execute($request->toArray());
                if (! is_array($payload)) {
                    throw new \RuntimeException('Titan Agent Runtime transport returned a non-array response.');
                }
                return RuntimeResponse::fromArray($payload);
            } catch (Throwable $e) {
                return new RuntimeResponse(
                    status: 'failed',
                    failure: new RuntimeFailure(
                        code: 'agent_runtime_transport_failed',
                        message: 'Titan Agent Runtime transport failed.',
                        retryable: true,
                        details: ['exception_class' => $e::class],
                    ),
                    metadata: ['runtime_contract' => AgentRuntimeContract::PROTOCOL, 'execution_authority' => 'none'],
                );
            }
        }

        if (interface_exists(self::LEGACY_RUNTIME) && $this->container->bound(self::LEGACY_RUNTIME)) {
            return $this->container->make(LegacyTitanAIRuntimeAdapter::class)->execute($request);
        }

        return $this->failClosed->execute($request);
    }
}
