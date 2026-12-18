<?php

declare(strict_types=1);

namespace App\Extensions\Chatbot\System\ValueObjects;

use InvalidArgumentException;

final class ChatbotRuntimeIdentity
{
    public function __construct(
        public readonly int $companyId,
        public readonly ?int $userId,
        public readonly ?int $workforceMemberId,
        public readonly ?string $workforceRoleId,
        public readonly ?int $workforceTaskId,
        public readonly ?string $runtimeProfileId,
        public readonly ?string $conversationId,
        public readonly ?string $channelId,
        public readonly ?string $sourceExtension,
        public readonly ?string $capability,
        public readonly ?string $capabilityVariant,
        public readonly ?string $vertical,
        public readonly ?string $workflowRef,
        public readonly ?string $traceId,
        public readonly ?string $correlationId,
        public readonly ?string $causationId,
    ) {
        if ($companyId < 1) throw new InvalidArgumentException('company_id is required.');
        if ($userId !== null && $userId < 1) throw new InvalidArgumentException('user_id must be positive when present.');
        if ($workforceMemberId !== null && $workforceMemberId < 1) throw new InvalidArgumentException('workforce_member_id must be positive when present.');
        if ($workforceTaskId !== null && $workforceTaskId < 1) throw new InvalidArgumentException('workforce_task_id must be positive when present.');
    }

    /** @return array<string,int|string|null> */
    public function toArray(): array
    {
        return [
            'company_id' => $this->companyId,
            'user_id' => $this->userId,
            'workforce_member_id' => $this->workforceMemberId,
            'workforce_role_id' => $this->workforceRoleId,
            'workforce_task_id' => $this->workforceTaskId,
            'runtime_profile_id' => $this->runtimeProfileId,
            'conversation_id' => $this->conversationId,
            'channel_id' => $this->channelId,
            'source_extension' => $this->sourceExtension,
            'capability' => $this->capability,
            'capability_variant' => $this->capabilityVariant,
            'vertical' => $this->vertical,
            'workflow_ref' => $this->workflowRef,
            'trace_id' => $this->traceId,
            'correlation_id' => $this->correlationId,
            'causation_id' => $this->causationId,
        ];
    }
}
