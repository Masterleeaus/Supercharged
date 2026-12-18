<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Http\Controllers\Webhook;

use App\Extensions\AIAgent\System\Enums\TriggerTypeEnum;
use App\Extensions\AIAgent\System\Enums\WorkflowStatusEnum;
use App\Extensions\AIAgent\System\Models\AIAgentWorkflow;
use App\Extensions\AIAgent\System\Triggers\AgentTriggerSignalGateway;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;

class GenericWebhookController extends Controller
{
    public function __construct(private readonly AgentTriggerSignalGateway $signals) {}

    /** Accept an inbound legacy webhook and route it to Titan Signal. */
    public function handle(string $uuid, Request $request): array
    {
        $workflow = AIAgentWorkflow::query()
            ->where('id', $uuid)
            ->where('trigger_type', TriggerTypeEnum::Webhook)
            ->where('status', WorkflowStatusEnum::Active)
            ->first();
        if ($workflow === null) return ['ok' => false, 'message' => 'Agent not found.'];

        $payload = $request->all();
        $result = $this->signals->emit($workflow, 'webhook', [
            'trigger_type' => 'webhook',
            'fired_at' => now()->toIso8601String(),
            'payload' => $payload,
        ], $payload);

        return [
            'ok' => ($result['accepted'] ?? false) === true,
            'status' => $result['status'] ?? 'not_accepted',
            'trigger_id' => $result['trigger_id'] ?? null,
        ];
    }
}
