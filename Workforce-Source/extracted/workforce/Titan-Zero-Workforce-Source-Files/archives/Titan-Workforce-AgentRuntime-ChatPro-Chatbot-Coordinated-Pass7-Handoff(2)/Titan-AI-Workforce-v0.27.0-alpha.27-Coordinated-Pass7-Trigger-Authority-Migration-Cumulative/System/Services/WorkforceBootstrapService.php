<?php

declare(strict_types=1);

namespace App\Extensions\TitanAIWorkforce\System\Services;

use App\Extensions\TitanAIWorkforce\System\Models\WorkforceDivision;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceTeam;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceManifestRegistry;

final class WorkforceBootstrapService
{
    public function __construct(private readonly WorkforceManifestRegistry $manifests) {}

    /**
     * Synchronise organisational containers declared by installed extension manifests.
     * This intentionally creates NO WorkforceMember rows. Employee activation remains explicit.
     */
    public function ensureDivisions(int $companyId): array
    {
        $out = [];
        foreach ($this->manifests->divisions() as $key => $definition) {
            $out[$key] = WorkforceDivision::query()->firstOrCreate(
                ['company_id' => $companyId, 'key' => $key],
                [
                    'name' => (string) ($definition['name'] ?? $key),
                    'purpose' => (string) ($definition['purpose'] ?? ''),
                    'is_active' => true,
                    'metadata' => ['definition_source' => 'extension_workforce_manifest', 'owner_extensions' => $definition['owner_extensions'] ?? []],
                ]
            );
        }

        $teams = [];
        foreach ($this->manifests->roles() as $role) {
            $divisionKey = (string) ($role['division'] ?? '');
            $division = $out[$divisionKey] ?? null;
            if (! $division) continue;
            $teamKey = trim((string) ($role['team'] ?? ''));
            if ($teamKey === '') continue;
            $compound = $divisionKey . ':' . $teamKey;
            if (isset($teams[$compound])) continue;
            $teams[$compound] = WorkforceTeam::query()->firstOrCreate(
                ['company_id' => $companyId, 'key' => $teamKey],
                [
                    'division_id' => $division->id,
                    'name' => ucwords(str_replace(['-', '_'], ' ', $teamKey)),
                    'purpose' => '',
                    'is_active' => true,
                    'metadata' => ['definition_source' => 'extension_workforce_manifest'],
                ]
            );
        }
        return $out;
    }
}
