<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime;

use App\Extensions\AIAgent\System\Engine\WorkflowEngine;
use App\Extensions\AIAgent\System\Enums\WorkflowRunStatusEnum;
use App\Extensions\AIAgent\System\Models\AIAgentWorkflow;
use InvalidArgumentException;

/** Workforce-invoked compatibility runner for old interaction recipes. */
final class LegacyWorkflowRecipeRuntime
{
    public const TRANSPORT = 'titan.agent-runtime.legacy-workflow/1';

    public function __construct(private readonly WorkflowEngine $engine) {}

    /** @return array<string,mixed> */
    public function execute(array $request): array
    {
        $companyId = (int) ($request['company_id'] ?? 0);
        $workflowId = (int) ($request['workflow_id'] ?? 0);
        $taskId = (int) ($request['workforce_task_id'] ?? 0);
        if ($companyId <= 0 || $workflowId <= 0 || $taskId <= 0) {
            throw new InvalidArgumentException('Legacy workflow runtime requires company_id, workflow_id and Workforce task authority.');
        }

        $identity = RuntimeIdentity::fromArray([
            'company_id' => $companyId,
            'user_id' => $request['user_id'] ?? null,
            'workforce_member_id' => $request['workforce_member_id'] ?? null,
            'workforce_task_id' => $taskId,
            'runtime_profile_id' => $request['runtime_profile_id'] ?? null,
            'source_extension' => 'ai-agent',
            'workflow_ref' => (string) $workflowId,
            'trace_id' => $request['trace_id'] ?? null,
            'correlation_id' => $request['correlation_id'] ?? null,
            'causation_id' => $request['causation_id'] ?? null,
        ]);

        return RuntimeIdentityContext::runWith($identity, function () use ($request, $companyId, $workflowId, $taskId): array {
            $workflow = AIAgentWorkflow::query()->forCompany($companyId)->find($workflowId);
            if (! $workflow || ! $workflow->isActive()) {
                throw new InvalidArgumentException('Legacy Agent workflow is unavailable, inactive, or outside company boundary.');
            }
            $memberId = (int) ($request['workforce_member_id'] ?? 0);
            if ($workflow->workforce_member_id && $memberId > 0 && (int) $workflow->workforce_member_id !== $memberId) {
                throw new InvalidArgumentException('Legacy Agent workflow Workforce member mismatch.');
            }

            $triggerType = trim((string) ($request['trigger_type'] ?? ''));
            $triggerData = is_array($request['trigger_data'] ?? null) ? $request['trigger_data'] : [];
            $context = is_array($request['context'] ?? null) ? $request['context'] : [];
            $context = array_merge($context, [
                'company_id' => $companyId,
                'workforce_member_id' => $memberId ?: null,
                'workforce_task_id' => $taskId,
                'runtime_profile_id' => $request['runtime_profile_id'] ?? null,
                'trace_id' => $request['trace_id'] ?? null,
                'correlation_id' => $request['correlation_id'] ?? null,
                'causation_id' => $request['causation_id'] ?? null,
            ]);
            $triggerData = array_merge($triggerData, [
                'trigger_type' => $triggerType,
                'workforce_authorized' => true,
                'workforce_task_id' => $taskId,
            ]);
            $run = $this->engine->run($workflow, $triggerData, $context);
            $awaiting = $run->status === WorkflowRunStatusEnum::AwaitingGovernance;
            return [
                'accepted' => true,
                'status' => $awaiting ? 'awaiting_governance' : $run->status->value,
                'legacy_workflow_id' => $workflowId,
                'legacy_workflow_run_id' => (int) $run->id,
                'steps_output' => $run->steps_output ?? [],
                'error_message' => $run->error_message,
                'requires_governance' => $awaiting,
                'execution_claimed' => false,
                'business_outcome_claimed' => false,
            ];
        });
    }
}
