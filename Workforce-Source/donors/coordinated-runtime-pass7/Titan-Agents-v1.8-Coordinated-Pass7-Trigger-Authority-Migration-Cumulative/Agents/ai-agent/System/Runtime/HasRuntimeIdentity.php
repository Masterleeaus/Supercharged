<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Auth;

trait HasRuntimeIdentity
{
    protected static function bootHasRuntimeIdentity(): void
    {
        static::addGlobalScope('titan_company', function (Builder $query): void {
            $identity = RuntimeIdentityContext::currentOrNull();
            $companyId = $identity?->companyId;
            if (($companyId === null || $companyId < 1) && Auth::check()) {
                $companyId = (int) Auth::user()?->getAttribute('company_id');
                if ($companyId < 1) {
                    $query->whereRaw('1 = 0');
                    return;
                }
            }
            if ($companyId !== null && $companyId > 0) {
                $query->where($query->getModel()->qualifyColumn('company_id'), $companyId);
            }
        });

        static::creating(function ($model): void {
            $identity = RuntimeIdentityContext::currentOrNull();
            if ($identity === null && Auth::check()) {
                $identity = RuntimeIdentity::fromUser(Auth::user());
            }
            if ($identity === null) {
                return;
            }
            foreach ($identity->toArray() as $key => $value) {
                if ($value !== null && ! array_key_exists($key, $model->getAttributes()) && $model->isFillable($key)) {
                    $model->setAttribute($key, $value);
                }
            }
        });
    }

    public function scopeForCompany(Builder $query, int $companyId): Builder
    {
        return $query->where($this->qualifyColumn('company_id'), $companyId);
    }
}
