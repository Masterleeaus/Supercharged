<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime;

use InvalidArgumentException;

final readonly class RuntimeIdentity
{
    public function __construct(
        public int $companyId,
        public ?int $userId = null,
        public ?int $workforceMemberId = null,
        public ?string $workforceRoleId = null,
        public ?int $workforceTaskId = null,
        public ?string $runtimeProfileId = null,
        public ?string $conversationId = null,
        public ?string $channelId = null,
        public ?string $sourceExtension = null,
        public ?string $capability = null,
        public ?string $capabilityVariant = null,
        public ?string $vertical = null,
        public ?string $workflowRef = null,
        public ?string $traceId = null,
        public ?string $correlationId = null,
        public ?string $causationId = null,
    ) {
        if ($companyId < 1) {
            throw new InvalidArgumentException('Titan Agent Runtime requires canonical company_id.');
        }
    }

    public static function fromArray(array $identity): self
    {
        return new self(
            companyId: (int) ($identity['company_id'] ?? 0),
            userId: isset($identity['user_id']) ? (int) $identity['user_id'] : null,
            workforceMemberId: isset($identity['workforce_member_id']) ? (int) $identity['workforce_member_id'] : null,
            workforceRoleId: self::nullableString($identity['workforce_role_id'] ?? null),
            workforceTaskId: isset($identity['workforce_task_id']) ? (int) $identity['workforce_task_id'] : null,
            runtimeProfileId: self::nullableString($identity['runtime_profile_id'] ?? null),
            conversationId: self::nullableString($identity['conversation_id'] ?? null),
            channelId: self::nullableString($identity['channel_id'] ?? null),
            sourceExtension: self::nullableString($identity['source_extension'] ?? null),
            capability: self::nullableString($identity['capability'] ?? null),
            capabilityVariant: self::nullableString($identity['capability_variant'] ?? null),
            vertical: self::nullableString($identity['vertical'] ?? null),
            workflowRef: self::nullableString($identity['workflow_ref'] ?? null),
            traceId: self::nullableString($identity['trace_id'] ?? null),
            correlationId: self::nullableString($identity['correlation_id'] ?? null),
            causationId: self::nullableString($identity['causation_id'] ?? null),
        );
    }

    public static function fromUser(object $user, array $overrides = []): self
    {
        $companyId = (int) (method_exists($user, 'getAttribute') ? $user->getAttribute('company_id') : ($user->company_id ?? 0));
        $userId = (int) (method_exists($user, 'getKey') ? $user->getKey() : ($user->id ?? 0));

        return self::fromArray(['company_id' => $companyId, 'user_id' => $userId > 0 ? $userId : null] + $overrides);
    }

    public function assertCompany(int $companyId): void
    {
        if ($companyId < 1 || $companyId !== $this->companyId) {
            throw new InvalidArgumentException('Titan Agent Runtime company boundary mismatch.');
        }
    }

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

    private static function nullableString(mixed $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }
        return (string) $value;
    }
}
