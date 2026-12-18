<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Engine;

use App\Extensions\AIAgent\System\Models\AIAgentWorkflow;
use App\Extensions\AIAgent\System\Models\AIAgentWorkflowRun;
use Exception;

/**
 * Executes only interaction-safe legacy workflow steps directly.
 * Everything else is converted into a Workforce-governed proposal.
 */
final class WorkflowStepExecutor
{
    /** @var string[] */
    private const INTERACTION_SAFE = ['ai_call', 'generate_report', 'path'];

    /** @var string[] Explicitly consequential/mutating legacy actions. */
    private const GOVERNED = ['send_message', 'memory', 'workflow'];

    public function __construct(
        private readonly ActionDispatcher $dispatcher,
        private readonly WorkflowGovernanceProposalGateway $governance,
    ) {}

    /**
     * @return array{context: array<string,mixed>, status: string, proposal: ?array<string,mixed>}
     */
    public function execute(
        string $type,
        array $config,
        array $context,
        AIAgentWorkflow $workflow,
        AIAgentWorkflowRun $run,
        string|int $stepRef,
    ): array {
        $type = trim($type);
        if ($type === '') {
            throw new Exception('WorkflowStepExecutor: step type is required.');
        }

        if (in_array($type, self::INTERACTION_SAFE, true)) {
            $action = $this->dispatcher->resolve($type);
            $next = $action->execute($config, $context, $workflow, $run);
            $pending = (bool) ($next['_titan_workflow_governance_pending'] ?? false);

            return [
                'context' => $next,
                'status' => $pending ? 'awaiting_governance' : 'completed',
                'proposal' => $pending && is_array($next['_titan_last_workflow_proposal'] ?? null)
                    ? $next['_titan_last_workflow_proposal']
                    : null,
            ];
        }

        // Explicit governed actions and every unknown/add-on action fail closed into Workforce.
        // Unknown actions are intentionally not resolved through ActionDispatcher here.
        $governed = in_array($type, self::GOVERNED, true) || ! in_array($type, self::INTERACTION_SAFE, true);
        if ($governed) {
            $proposal = $this->governance->propose($type, $config, $context, $workflow, $run, $stepRef);
            $context['workflow_governance_proposals'] = array_values(array_merge(
                is_array($context['workflow_governance_proposals'] ?? null) ? $context['workflow_governance_proposals'] : [],
                [$proposal],
            ));
            $context['_titan_workflow_governance_pending'] = true;
            $context['_titan_last_workflow_proposal'] = $proposal;

            return ['context' => $context, 'status' => 'awaiting_governance', 'proposal' => $proposal];
        }

        throw new Exception("WorkflowStepExecutor: unsupported step [{$type}].");
    }
}
