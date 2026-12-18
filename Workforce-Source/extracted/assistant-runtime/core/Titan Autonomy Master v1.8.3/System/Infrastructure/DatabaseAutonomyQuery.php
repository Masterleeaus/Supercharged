<?php

declare(strict_types=1);

namespace App\Extensions\TitanAutonomy\System\Infrastructure;

use App\Extensions\TitanAutonomy\System\Contracts\AutonomyQueryContract;
use Illuminate\Support\Facades\DB;

final class DatabaseAutonomyQuery implements AutonomyQueryContract
{
    public function capabilityStates(int $companyId): array
    {
        return array_map(fn ($row) => $this->normalise((array) $row), app(\Illuminate\Database\DatabaseManager::class)->table('titan_autonomy_capability_states')
            ->where('company_id', $companyId)
            ->orderBy('capability')->orderBy('workflow_key')->limit(1000)->get()->all());
    }

    public function capabilityState(int $companyId, string $capability, string $workflowKey): ?array
    {
        $row = app(\Illuminate\Database\DatabaseManager::class)->table('titan_autonomy_capability_states')
            ->where('company_id', $companyId)
            ->where('capability', $capability)
            ->where('workflow_key', $workflowKey)
            ->first();
        return $row ? $this->normalise((array) $row) : null;
    }

    public function learningEvents(int $companyId, ?string $capability = null, ?string $workflowKey = null, int $limit = 1000): array
    {
        $query = app(\Illuminate\Database\DatabaseManager::class)->table('titan_learning_events')->where('company_id', $companyId);
        if ($capability !== null) $query->where('capability', $capability);
        if ($workflowKey !== null) $query->where('workflow_key', $workflowKey);
        return array_map(fn ($row) => $this->normalise((array) $row), $query->orderByDesc('id')->limit(max(1, min(5000, $limit)))->limit(1000)->get()->all());
    }

    public function learningPreferences(int $companyId, ?int $userId = null): array
    {
        $query = app(\Illuminate\Database\DatabaseManager::class)->table('titan_learning_preferences')->where('company_id', $companyId);
        if ($userId !== null) $query->where('user_id', $userId);
        return array_map(fn ($row) => $this->normalise((array) $row), $query->orderBy('scope')->orderBy('preference_key')->limit(1000)->get()->all());
    }

    public function learningSettings(int $companyId): array
    {
        $row = app(\Illuminate\Database\DatabaseManager::class)->table('titan_learning_settings')->where('company_id', $companyId)->first();
        return $row ? $this->normalise((array) $row) : [];
    }

    public function tenantPolicy(int $companyId): ?array
    {
        $row = app(\Illuminate\Database\DatabaseManager::class)->table('titan_autonomy_policies')->where('scope_type', 'tenant')->where('scope_key', 'tenant:' . $companyId)->where('active', true)->first();
        return $row ? $this->normalise((array) $row) : null;
    }

    public function platformPolicy(): ?array
    {
        $row = app(\Illuminate\Database\DatabaseManager::class)->table('titan_autonomy_policies')->where('scope_type', 'platform')->where('scope_key', 'global')->where('active', true)->first();
        return $row ? $this->normalise((array) $row) : null;
    }

    public function handshakes(int $companyId, ?string $capability = null, ?string $workflowKey = null, int $limit = 100): array
    {
        $query = app(\Illuminate\Database\DatabaseManager::class)->table('titan_autonomy_handshakes')->where('company_id', $companyId);
        if ($capability !== null) $query->where('capability', $capability);
        if ($workflowKey !== null) $query->where('workflow_key', $workflowKey);
        return array_map(fn ($row) => $this->normalise((array) $row), $query->orderByDesc('id')->limit(max(1, min(1000, $limit)))->limit(1000)->get()->all());
    }

    public function regressions(int $companyId, ?string $capability = null, ?string $workflowKey = null, int $limit = 100): array
    {
        $query = app(\Illuminate\Database\DatabaseManager::class)->table('titan_autonomy_regressions')->where('company_id', $companyId);
        if ($capability !== null) $query->where('capability', $capability);
        if ($workflowKey !== null) $query->where('workflow_key', $workflowKey);
        return array_map(fn ($row) => $this->normalise((array) $row), $query->orderByDesc('id')->limit(max(1, min(1000, $limit)))->limit(1000)->get()->all());
    }

    private function normalise(array $row): array
    {
        foreach ($row as $key => $value) {
            if (str_ends_with($key, '_json') && is_string($value) && $value !== '') {
                $decoded = json_decode($value, true);
                if (json_last_error() === JSON_ERROR_NONE) {
                    $row[substr($key, 0, -5)] = $decoded;
                }
            }
        }
        return $row;
    }
}
