<?php

declare(strict_types=1);

namespace App\Extensions\TitanSignalEngine\System\Services;

use InvalidArgumentException;

final class PruneCandidateHasher
{
    /** @param list<string> $eventIds */
    public function hash(string $scope, ?int $companyId, array $eventIds): string
    {
        if (! in_array($scope, ['tenant', 'system'], true)) {
            throw new InvalidArgumentException('Unsupported Signal prune scope.');
        }
        if ($scope === 'tenant' && $companyId === null) {
            throw new InvalidArgumentException('Tenant prune candidate hash requires company_id.');
        }
        if ($scope === 'system' && $companyId !== null) {
            throw new InvalidArgumentException('System prune candidate hash cannot include company_id.');
        }
        $ids = array_values(array_unique(array_map('strval', $eventIds)));
        sort($ids, SORT_STRING);
        return hash('sha256', json_encode([
            'scope' => $scope,
            'company_id' => $companyId,
            'event_ids' => $ids,
        ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
    }
}
