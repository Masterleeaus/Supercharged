<?php

declare(strict_types=1);

namespace App\Extensions\AIChatPro\System\Runtime;

use App\Extensions\AIChatPro\System\Models\AIChatProRuntimeContext;
use InvalidArgumentException;

final class RuntimeContextStore
{
    public function put(int $chatId, RuntimeIdentity $identity): AIChatProRuntimeContext
    {
        if ($chatId < 1) {
            throw new InvalidArgumentException('AI Chat Pro runtime context requires a valid chat id.');
        }

        $existing = AIChatProRuntimeContext::query()->where('chat_id', $chatId)->first();
        if ($existing !== null && (int) $existing->company_id !== $identity->companyId) {
            throw new InvalidArgumentException('AI Chat Pro chat cannot cross company_id boundaries.');
        }

        return AIChatProRuntimeContext::query()->updateOrCreate(
            ['chat_id' => $chatId],
            [
                'company_id' => $identity->companyId,
                'user_id' => $identity->userId,
                'workforce_member_id' => $identity->workforceMemberId,
                'workforce_role_id' => $identity->workforceRoleId,
                'workforce_task_id' => $identity->workforceTaskId,
                'runtime_profile_id' => $identity->runtimeProfileId,
                'channel_id' => $identity->channelId,
                'source_extension' => $identity->sourceExtension,
                'capability' => $identity->capability,
                'capability_variant' => $identity->capabilityVariant,
                'vertical' => $identity->vertical,
                'workflow_ref' => $identity->workflowRef,
                'trace_id' => $identity->traceId,
                'correlation_id' => $identity->correlationId,
                'causation_id' => $identity->causationId,
            ],
        );
    }

    public function get(int $chatId, int $companyId): ?RuntimeIdentity
    {
        $row = AIChatProRuntimeContext::query()->forCompany($companyId)->where('chat_id', $chatId)->first();
        return $row?->toRuntimeIdentity();
    }
}
