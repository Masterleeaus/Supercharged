<?php

declare(strict_types=1);

namespace App\Extensions\TitanSignalEngine\System\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use InvalidArgumentException;

final class SignalArchiveCatalogRow extends Model
{
    protected $table = 'titan_signal_archive_catalog';
    protected $guarded = [];
    protected $casts = [
        'company_id' => 'integer',
        'tenant_key' => 'integer',
        'archive_sequence' => 'integer',
        'privacy_projected' => 'boolean',
        'occurred_at' => 'immutable_datetime',
        'recorded_at' => 'immutable_datetime',
    ];

    /** @param Builder<SignalArchiveCatalogRow> $query */
    public function scopeInScope(Builder $query, string $scope, ?int $companyId): Builder
    {
        if (! in_array($scope, ['tenant', 'system'], true)) {
            throw new InvalidArgumentException('Signal archive catalog scope must be tenant or system.');
        }
        $query->where('scope', $scope);
        if ($scope === 'tenant') {
            if ($companyId === null || $companyId < 1) {
                throw new InvalidArgumentException('company_id is required for tenant archive queries.');
            }
            return $query->where('company_id', $companyId);
        }
        return $query->whereNull('company_id');
    }
}
