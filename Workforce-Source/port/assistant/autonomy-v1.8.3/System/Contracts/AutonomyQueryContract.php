<?php

declare(strict_types=1);

namespace App\Extensions\TitanAutonomy\System\Contracts;

interface AutonomyQueryContract
{
    public function capabilityStates(int $companyId): array;
    public function capabilityState(int $companyId, string $capability, string $workflowKey): ?array;
    public function learningEvents(int $companyId, ?string $capability = null, ?string $workflowKey = null, int $limit = 1000): array;
    public function learningPreferences(int $companyId, ?int $userId = null): array;
    public function learningSettings(int $companyId): array;
    public function tenantPolicy(int $companyId): ?array;
    public function platformPolicy(): ?array;
    public function handshakes(int $companyId, ?string $capability = null, ?string $workflowKey = null, int $limit = 100): array;
    public function regressions(int $companyId, ?string $capability = null, ?string $workflowKey = null, int $limit = 100): array;
}
