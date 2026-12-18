<?php

declare(strict_types=1);

namespace App\Extensions\TitanAIWorkforce\System\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class WorkforceDivision extends Model
{
    use SoftDeletes;

    protected $table = 'ext_titan_ai_workforce_divisions';
    protected $guarded = [];
    protected $casts = ['metadata' => 'array', 'is_active' => 'boolean'];

    public function scopeForCompany($query, int $companyId) { return $query->where('company_id', $companyId); }
    public function teams(): HasMany { return $this->hasMany(WorkforceTeam::class, 'division_id'); }
    public function members(): HasMany { return $this->hasMany(WorkforceMember::class, 'division_id'); }
}
