<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Jobs;

use App\Extensions\AIAgent\System\Models\AIAgentWorkflow;
use App\Extensions\AIAgent\System\Triggers\AgentTriggerSignalGateway;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Str;
use RuntimeException;

class ExecuteDelayedActionJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public readonly string $triggerId;

    public function __construct(
        public readonly int $workflowId,
        public readonly array $context = [],
        public readonly array $triggerData = [],
        ?string $triggerId = null,
    ) {
        $this->triggerId = trim((string) $triggerId) ?: (string) Str::uuid();
    }

    public function handle(AgentTriggerSignalGateway $signals): void
    {
        $workflow = AIAgentWorkflow::query()->find($this->workflowId);
        if ($workflow === null || ! $workflow->isActive()) return;
        $result = $signals->emit($workflow, 'delayed', array_merge($this->triggerData, [
            'trigger_type' => 'delayed',
            'fired_at' => now()->toIso8601String(),
        ]), $this->context, $this->triggerId);
        if (($result['accepted'] ?? false) !== true) {
            throw new RuntimeException('Delayed legacy Agent trigger was not accepted by Titan Signal: ' . ($result['status'] ?? 'unknown'));
        }
    }
}
