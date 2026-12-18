<?php

declare(strict_types=1);

namespace App\Extensions\TitanAutonomy\System\Services;

use App\Extensions\TitanAutonomy\System\Contracts\AutonomyControlStoreContract;
use App\Extensions\TitanAutonomy\System\Contracts\ControlPlaneAuditSinkContract;

final class LearningResetService
{
    public function __construct(
        private readonly AutonomyControlStoreContract $store,
        private readonly string $policyVersion,
        private readonly ?ControlPlaneAuditSinkContract $audit = null,
    ) {}

    public function resetCapability(
        int $companyId,
        string $capability,
        string $workflowKey,
        string $targetLevel = 'manual',
        ?int $actorUserId = null,
        ?string $correlationId = null,
    ): void {
        if (!in_array($targetLevel, ['manual', 'assist'], true)) $targetLevel = 'manual';
        $this->store->resetCapabilityLearning($companyId, $capability, $workflowKey, $targetLevel, $this->policyVersion);
        $this->audit?->record([
            'company_id' => $companyId,
            'user_id' => $actorUserId,
            'event_type' => 'learning.capability_reset',
            'capability' => $capability,
            'workflow_key' => $workflowKey,
            'payload' => ['target_level' => $targetLevel, 'evidence_cleared' => true],
            'policy_version' => $this->policyVersion,
            'correlation_id' => $correlationId,
        ]);
    }

    public function clearPreferences(int $companyId, ?int $userId = null, ?int $actorUserId = null, ?string $correlationId = null): int
    {
        $deleted = $this->store->clearPreferences($companyId, $userId);
        $this->audit?->record([
            'company_id' => $companyId,
            'user_id' => $actorUserId,
            'event_type' => 'learning.preferences_cleared',
            'payload' => ['subject_user_id' => $userId, 'deleted_count' => $deleted],
            'policy_version' => $this->policyVersion,
            'correlation_id' => $correlationId,
        ]);
        return $deleted;
    }
}
