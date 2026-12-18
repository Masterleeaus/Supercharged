<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime\Services;

use App\Extensions\AIAgent\System\Models\AIAgentMemory;
use App\Extensions\AIAgent\System\Runtime\RuntimeIdentity;
use App\Extensions\AIAgent\System\Runtime\RuntimeProfile;

final class RuntimeMemoryContext
{
    public function systemPrompt(RuntimeIdentity $identity, RuntimeProfile $profile): string
    {
        if (! $profile->memoryEnabled) {
            return '';
        }

        $query = AIAgentMemory::query()->where('company_id', $identity->companyId);
        $query->where(function ($scope) use ($identity, $profile): void {
            $hasScope = false;
            if (($identity->workforceMemberId ?? 0) > 0) {
                $scope->where('workforce_member_id', $identity->workforceMemberId);
                $hasScope = true;
            }
            if ($identity->runtimeProfileId !== null) {
                $method = $hasScope ? 'orWhere' : 'where';
                $scope->{$method}('runtime_profile_id', $identity->runtimeProfileId);
                $hasScope = true;
            }
            if ($profile->includeUserMemory && ($identity->userId ?? 0) > 0) {
                $method = $hasScope ? 'orWhere' : 'where';
                $scope->{$method}('user_id', $identity->userId);
                $hasScope = true;
            }
            if (! $hasScope) {
                $scope->whereRaw('1 = 0');
            }
        });

        $memories = $query->latest()->limit(30)->pluck('memory')->filter()->values();
        if ($memories->isEmpty()) {
            return '';
        }

        $lines = ["## Runtime memory (non-authoritative conversational context)", ''];
        foreach ($memories as $memory) {
            $lines[] = '- ' . trim((string) $memory);
        }
        return implode("\n", $lines);
    }
}
