<?php

declare(strict_types=1);

namespace App\Extensions\TitanAIWorkforce\System\Models;

use Illuminate\Database\Eloquent\Model;

final class WorkforceEscalation extends Model
{
    protected $table = 'ext_titan_ai_workforce_escalations';
    protected $guarded = [];
    protected $casts = ['evidence_refs' => 'array', 'confidence' => 'float', 'resolved_at' => 'datetime', 'metadata' => 'array'];

    public function scopeForCompany($query, int $companyId) { return $query->where('company_id', $companyId); }
}
