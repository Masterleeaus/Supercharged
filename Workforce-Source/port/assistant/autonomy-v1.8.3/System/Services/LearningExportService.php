<?php

declare(strict_types=1);

namespace App\Extensions\TitanAutonomy\System\Services;

use App\Extensions\TitanAutonomy\System\Contracts\AutonomyQueryContract;

final class LearningExportService
{
    public function __construct(private readonly AutonomyQueryContract $query) {}

    public function exportTenant(int $companyId): array
    {
        return [
            'schema' => 'titan-learning-export-v1',
            'company_id' => $companyId,
            'exported_at' => gmdate(DATE_ATOM),
            'capability_states' => $this->query->capabilityStates($companyId),
            'learning_settings' => $this->query->learningSettings($companyId),
            'learning_preferences' => $this->query->learningPreferences($companyId),
            'learning_events' => $this->query->learningEvents($companyId, limit: 5000),
            'handshakes' => $this->query->handshakes($companyId, limit: 1000),
            'regressions' => $this->query->regressions($companyId, limit: 1000),
        ];
    }
}
