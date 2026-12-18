<?php

declare(strict_types=1);

namespace App\Extensions\TitanAIWorkforce\System\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class WorkforceTeam extends Model
{
    use SoftDeletes;
    protected $table = 'ext_titan_ai_workforce_teams';
    protected $guarded = [];
    protected $casts = ['metadata' => 'array', 'is_active' => 'boolean'];
    public function scopeForCompany($query, int $companyId) { return $query->where('company_id', $companyId); }
    public function division(): BelongsTo { return $this->belongsTo(WorkforceDivision::class, 'division_id'); }
    public function members(): HasMany { return $this->hasMany(WorkforceMember::class, 'team_id'); }
}
