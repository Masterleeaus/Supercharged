<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime;

use App\Extensions\AIAgent\System\Runtime\Contracts\AgentRuntimeExecutor;
use App\Extensions\AIAgent\System\Runtime\Contracts\RuntimeFailure;
use App\Extensions\AIAgent\System\Runtime\Contracts\RuntimeRequest;
use App\Extensions\AIAgent\System\Runtime\Contracts\RuntimeResponse;
use App\Extensions\AIAgent\System\Runtime\Contracts\RuntimeToolProposal;
use App\Extensions\AIAgent\System\Runtime\Services\RuntimeConversationStore;
use App\Extensions\AIAgent\System\Runtime\Services\RuntimeMemoryContext;
use App\Extensions\AIAgent\System\Runtime\Services\RuntimeProfileResolver;
use App\Extensions\AIAgent\System\Runtime\Services\RuntimePromptBuilder;
use App\Extensions\AIAgent\System\Services\AIAgentChatService;
use App\Extensions\AIAgent\System\Services\ToolCallingService;
use Illuminate\Support\Str;
use Throwable;

final class TitanAgentRuntime implements AgentRuntimeExecutor
{
    public function __construct(
        private readonly AIAgentChatService $chat,
        private readonly ToolCallingService $tools,
        private readonly RuntimeProfileResolver $profiles,
        private readonly RuntimeConversationStore $conversations,
        private readonly RuntimeMemoryContext $memory,
        private readonly RuntimePromptBuilder $prompts,
    ) {}

    public function execute(RuntimeRequest $request): RuntimeResponse
    {
        return RuntimeIdentityContext::runWith($request->identity, function () use ($request): RuntimeResponse {
            $runUuid = (string) Str::uuid();
            try {
                $profile = $this->profiles->resolve($request);
                $conversation = $this->conversations->resolve($request);
                $history = $this->conversations->history($conversation, $profile->historyTurns);
                $systemPrompt = $this->prompts->systemPrompt($request, $profile, $this->memory->systemPrompt($request->identity, $profile));
                $this->conversations->record($conversation, 'inbound', $request->instruction, $runUuid, ['kind' => 'runtime_input']);

                $proposal = $this->toolProposal($request, $profile, $systemPrompt, $history);
                if ($proposal !== null) {
                    return new RuntimeResponse(
                        status: 'tool_proposal',
                        output: ['message' => 'A governed tool proposal was generated; no tool was executed.'],
                        toolProposals: [$proposal],
                        runUuid: $runUuid,
                        metadata: $this->metadata($profile, 'proposal'),
                    );
                }

                $messages = array_merge($history, [['role' => 'user', 'content' => $request->instruction]]);
                $text = $this->chat->forUser($request->identity->userId)->chat(
                    $systemPrompt,
                    $messages,
                    $profile->engine,
                    $profile->model,
                    $profile->webSearch,
                );
                $this->conversations->record($conversation, 'outbound', $text, $runUuid, ['kind' => 'runtime_output']);

                return new RuntimeResponse(
                    status: 'completed',
                    output: $this->normalizeOutput($text, $request->responseMode),
                    runUuid: $runUuid,
                    metadata: $this->metadata($profile, 'model'),
                );
            } catch (Throwable $e) {
                return new RuntimeResponse(
                    status: 'failed',
                    failure: new RuntimeFailure(
                        code: 'titan_agent_runtime_failed',
                        message: 'Titan Agent Runtime could not complete the reasoning turn.',
                        retryable: true,
                        details: ['exception_class' => $e::class],
                    ),
                    runUuid: $runUuid,
                    metadata: ['runtime' => 'titan-agent-runtime', 'execution_authority' => 'none'],
                );
            }
        });
    }

    /** @param callable(string,array<string,mixed>):void $onEvent */
    public function stream(RuntimeRequest $request, callable $onEvent): RuntimeResponse
    {
        $response = $this->execute($request);
        if ($response->status === 'tool_proposal') {
            foreach ($response->toolProposals as $proposal) {
                $onEvent('tool_proposal', $proposal->toArray());
            }
        } elseif ($response->status === 'completed') {
            $onEvent('runtime_output', $response->output);
        } elseif ($response->failure !== null) {
            $onEvent('runtime_error', $response->failure->toArray());
        }
        $onEvent('done', ['run_uuid' => $response->runUuid, 'status' => $response->status]);
        return $response;
    }

    private function toolProposal(RuntimeRequest $request, RuntimeProfile $profile, string $systemPrompt, array $history): ?RuntimeToolProposal
    {
        if ($request->toolPermissions === []) {
            return null;
        }
        $configured = array_keys((array) config('ai-agent.tools', []));
        $allowed = array_values(array_intersect(array_values(array_unique($request->toolPermissions)), $configured));
        if ($allowed === []) {
            return null;
        }

        $selection = $this->tools->call(
            $this->prompts->toolSelectionMessage($systemPrompt, $history, $request->instruction),
            $allowed,
        );
        $tool = isset($selection['tool']) ? (string) $selection['tool'] : '';
        if ($tool === '') {
            return null;
        }
        if (! in_array($tool, $allowed, true)) {
            throw new \LogicException('Titan Agent Runtime model requested a tool outside the allowed proposal set.');
        }

        $mapping = (array) ($request->metadata['tool_capability_map'][$tool] ?? []);
        $capability = trim((string) ($mapping['capability'] ?? $tool));
        $variant = isset($mapping['capability_variant']) ? trim((string) $mapping['capability_variant']) : null;
        $confidence = isset($mapping['confidence']) ? (float) $mapping['confidence'] : null;
        $evidenceRefs = array_values(array_map('strval', (array) ($request->metadata['evidence_refs'] ?? [])));

        return new RuntimeToolProposal(
            capability: $capability,
            capabilityVariant: $variant ?: null,
            arguments: (array) ($selection['params'] ?? []),
            confidence: $confidence,
            evidenceRefs: $evidenceRefs,
        );
    }

    /** @return array<string,mixed> */
    private function normalizeOutput(string $text, string $responseMode): array
    {
        if ($responseMode === 'json') {
            $decoded = json_decode($text, true);
            if (is_array($decoded)) {
                return $decoded;
            }
        }
        return ['text' => $text];
    }

    /** @return array<string,mixed> */
    private function metadata(RuntimeProfile $profile, string $mode): array
    {
        return [
            'runtime' => 'titan-agent-runtime',
            'runtime_profile_id' => $profile->id,
            'runtime_profile_fingerprint' => $profile->fingerprint,
            'mode' => $mode,
            'execution_authority' => 'none',
            'consequential_tool_execution' => false,
        ];
    }
}
