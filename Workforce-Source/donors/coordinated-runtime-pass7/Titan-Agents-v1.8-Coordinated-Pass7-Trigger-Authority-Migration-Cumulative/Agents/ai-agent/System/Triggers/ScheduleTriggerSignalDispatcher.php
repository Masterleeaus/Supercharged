<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Triggers;

use App\Extensions\AIAgent\System\Enums\TriggerTypeEnum;
use App\Extensions\AIAgent\System\Enums\WorkflowStatusEnum;
use App\Extensions\AIAgent\System\Models\AIAgentWorkflow;
use Exception;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/** Evaluates legacy cron definitions but delegates trigger authority to Titan Signal + Workforce. */
final class ScheduleTriggerSignalDispatcher
{
    public function __construct(
        private readonly ScheduleTrigger $scheduleTrigger,
        private readonly AgentTriggerSignalGateway $signals,
    ) {}

    public function dispatchDue(?Command $command = null): int
    {
        $candidates = AIAgentWorkflow::query()
            ->where('status', WorkflowStatusEnum::Active)
            ->where('trigger_type', TriggerTypeEnum::Schedule)
            ->get();

        $command?->line("[AIAgent] Found {$candidates->count()} active legacy scheduled recipe(s).");
        $emitted = 0;
        foreach ($candidates as $workflow) {
            if (! $this->scheduleTrigger->shouldFire($workflow)) {
                continue;
            }
            $triggerData = $this->scheduleTrigger->buildTriggerData($workflow);
            $result = $this->signals->emit($workflow, 'schedule', $triggerData);
            Log::info('[AIAgent] Legacy schedule routed to Titan Signal', [
                'workflow_id' => $workflow->id,
                'accepted' => (bool) ($result['accepted'] ?? false),
                'status' => $result['status'] ?? null,
            ]);
            if (($result['accepted'] ?? false) !== true) {
                $command?->error("[AIAgent] Workflow #{$workflow->id} trigger not accepted: " . ($result['status'] ?? 'unknown'));
                continue;
            }
            $this->updateNextRunAt($workflow);
            $emitted++;
            $command?->info("[AIAgent] Workflow #{$workflow->id} trigger emitted to Titan Signal.");
        }
        return $emitted;
    }

    private function updateNextRunAt(AIAgentWorkflow $workflow): void
    {
        $cron = $workflow->trigger_config['cron'] ?? null;
        if (empty($cron)) return;
        try {
            $workflow->update(['next_run_at' => $this->scheduleTrigger->nextRunAt($cron)]);
        } catch (Exception $e) {
            Log::warning('[AIAgent] Could not calculate next legacy schedule time.', ['workflow_id'=>$workflow->id,'error'=>$e->getMessage()]);
        }
    }
}
