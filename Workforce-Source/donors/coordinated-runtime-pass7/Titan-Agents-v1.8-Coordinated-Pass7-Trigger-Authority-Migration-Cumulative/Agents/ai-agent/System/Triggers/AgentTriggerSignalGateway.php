<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Triggers;

use App\Extensions\AIAgent\System\Models\AIAgentWorkflow;
use Illuminate\Contracts\Container\Container;
use Illuminate\Support\Str;
use Throwable;

/** Routes legacy business triggers into Titan Signal. It never executes a workflow. */
final class AgentTriggerSignalGateway
{
    public const SCHEMA = 'titan.agent-trigger/1';
    public const EVENT_TYPE = 'agent.runtime.trigger.requested';
    public const SIGNAL = 'titan.signal';

    public function __construct(private readonly Container $app) {}

    /** @return array<string,mixed> */
    public function emit(AIAgentWorkflow $workflow, string $triggerType, array $triggerData = [], array $context = [], ?string $triggerId = null): array
    {
        $companyId = (int) $workflow->company_id;
        $triggerType = trim($triggerType);
        $triggerId = trim((string) $triggerId) ?: (string) Str::uuid();

        $envelope = [
            'schema' => self::SCHEMA,
            'event_type' => self::EVENT_TYPE,
            'trigger_id' => $triggerId,
            'trigger_type' => $triggerType,
            'company_id' => $companyId,
            'user_id' => $workflow->user_id ? (int) $workflow->user_id : null,
            'workforce_member_id' => $workflow->workforce_member_id ? (int) $workflow->workforce_member_id : null,
            'runtime_profile_id' => $workflow->runtime_profile_id ?: null,
            'workflow_id' => (int) $workflow->id,
            'workflow_ref' => (string) $workflow->id,
            'source_extension' => 'ai-agent',
            'trace_id' => $context['trace_id'] ?? (string) Str::uuid(),
            'correlation_id' => $context['correlation_id'] ?? $triggerId,
            'causation_id' => $context['causation_id'] ?? null,
            'trigger_data' => $triggerData,
            'context' => $context,
            'requires_workforce' => true,
            'execution_claimed' => false,
            'business_outcome_claimed' => false,
        ];

        if ($companyId <= 0) {
            return $envelope + ['accepted' => false, 'status' => 'company_context_missing'];
        }
        if (! in_array($triggerType, ['schedule', 'webhook', 'delayed'], true)) {
            return $envelope + ['accepted' => false, 'status' => 'unsupported_trigger_type'];
        }
        if (! $this->app->bound(self::SIGNAL)) {
            return $envelope + ['accepted' => false, 'status' => 'titan_signal_unavailable'];
        }

        try {
            $signal = $this->app->make(self::SIGNAL);
            if (! is_object($signal) || ! method_exists($signal, 'emit')) {
                return $envelope + ['accepted' => false, 'status' => 'invalid_titan_signal_adapter'];
            }
            $signal->emit(self::EVENT_TYPE, $envelope);
            return $envelope + ['accepted' => true, 'status' => 'emitted_to_titan_signal'];
        } catch (Throwable $e) {
            report($e);
            return $envelope + ['accepted' => false, 'status' => 'titan_signal_emit_failed'];
        }
    }
}
