<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Engine;

use App\Extensions\AIAgent\System\Models\AIAgentWorkflow;
use App\Extensions\AIAgent\System\Models\AIAgentWorkflowRun;
use Illuminate\Contracts\Container\Container;
use Illuminate\Support\Str;
use Throwable;

/** Late-bound bridge from legacy Agent workflows into Titan AI Workforce. */
final class WorkflowGovernanceProposalGateway
{
    public const RECEIVER = 'titan.ai-workforce.workflow-proposal/1';

    public function __construct(private readonly Container $app) {}

    /** @return array<string,mixed> */
    public function propose(
        string $action,
        array $config,
        array $context,
        AIAgentWorkflow $workflow,
        AIAgentWorkflowRun $run,
        string|int $stepRef,
    ): array {
        $companyId = (int) ($run->company_id ?: $workflow->company_id ?: ($context['company_id'] ?? 0));
        $proposal = [
            'schema' => 'titan.agent-workflow-proposal/1',
            'proposal_id' => (string) Str::uuid(),
            'company_id' => $companyId,
            'user_id' => $run->user_id ?: $workflow->user_id,
            'workforce_member_id' => $run->workforce_member_id ?: $workflow->workforce_member_id,
            'workforce_task_id' => $run->workforce_task_id ?: ($context['workforce_task_id'] ?? null),
            'runtime_profile_id' => $run->runtime_profile_id ?: $workflow->runtime_profile_id,
            'workflow_id' => (int) $workflow->id,
            'workflow_run_id' => (int) $run->id,
            'step_ref' => (string) $stepRef,
            'action' => $action,
            'arguments' => $config,
            'conversation_id' => $context['conversation_id'] ?? null,
            'channel_id' => $context['channel_id'] ?? ($workflow->channel_id ?? null),
            'source_extension' => 'ai-agent',
            'trace_id' => $run->trace_id ?: ($context['trace_id'] ?? null),
            'correlation_id' => $run->correlation_id ?: ($context['correlation_id'] ?? null),
            'causation_id' => $run->causation_id ?: ($context['causation_id'] ?? null),
            'requires_governance' => true,
            'execution_claimed' => false,
            'business_outcome_claimed' => false,
        ];

        if ($companyId <= 0) {
            return $proposal + ['accepted' => false, 'status' => 'company_context_missing'];
        }
        if (! $this->app->bound(self::RECEIVER)) {
            return $proposal + ['accepted' => false, 'status' => 'workforce_unavailable'];
        }

        try {
            $receiver = $this->app->make(self::RECEIVER);
            $result = is_callable($receiver)
                ? $receiver($proposal)
                : (method_exists($receiver, 'receive') ? $receiver->receive($proposal) : null);

            if (! is_array($result)) {
                return $proposal + ['accepted' => false, 'status' => 'invalid_workforce_receiver'];
            }

            return array_merge($proposal, $result, [
                'requires_governance' => true,
                'execution_claimed' => false,
                'business_outcome_claimed' => false,
            ]);
        } catch (Throwable $e) {
            report($e);
            return $proposal + ['accepted' => false, 'status' => 'workforce_receiver_failed'];
        }
    }
}
