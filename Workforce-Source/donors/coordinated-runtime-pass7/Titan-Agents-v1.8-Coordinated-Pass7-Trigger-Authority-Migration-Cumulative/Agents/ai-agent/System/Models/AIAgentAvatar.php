<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Models;

use App\Extensions\AIAgent\System\Runtime\HasRuntimeIdentity;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AIAgentAvatar extends Model
{
    use HasRuntimeIdentity;

    protected $table = 'ext_ai_agent_avatars';

    protected $fillable = [
        'company_id',
        'workforce_member_id',
        'runtime_profile_id',
        'user_id',
        'avatar',
    ];

    protected $appends = ['avatar_url'];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function getAvatarUrlAttribute(): string
    {
        if (str_starts_with($this->avatar, 'http') || str_starts_with($this->avatar, '/')) {
            return $this->avatar;
        }

        return '/' . $this->avatar;
    }
}
