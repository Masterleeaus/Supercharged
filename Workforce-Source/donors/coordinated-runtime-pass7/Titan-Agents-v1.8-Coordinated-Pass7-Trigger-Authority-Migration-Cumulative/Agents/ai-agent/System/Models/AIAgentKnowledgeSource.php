<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Models;

use App\Extensions\AIAgent\System\Runtime\HasRuntimeIdentity;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

class AIAgentKnowledgeSource extends Model
{
    use HasRuntimeIdentity;

    protected $table = 'ext_ai_agent_knowledge_sources';

    protected $fillable = [
        'company_id',
        'workforce_member_id',
        'runtime_profile_id',
        'user_id',
        'name',
        'type',
        'content',
        'file_name',
    ];

    public function scopeForUser(Builder $query, int $userId): Builder
    {
        return $query->where('user_id', $userId);
    }
}
