<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Models;

use App\Extensions\AIAgent\System\Runtime\HasRuntimeIdentity;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AIAgentMemory extends Model
{
    use HasRuntimeIdentity;

    protected $table = 'ext_ai_agent_memories';

    protected $fillable = [
        'company_id',
        'workforce_member_id',
        'runtime_profile_id',
        'user_id',
        'memory',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }
}
