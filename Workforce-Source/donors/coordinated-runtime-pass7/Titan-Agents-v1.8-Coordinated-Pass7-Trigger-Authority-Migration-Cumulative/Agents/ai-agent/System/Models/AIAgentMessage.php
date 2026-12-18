<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Models;

use App\Extensions\AIAgent\System\Runtime\HasRuntimeIdentity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AIAgentMessage extends Model
{
    use HasRuntimeIdentity;

    protected $table = 'ext_ai_agent_messages';

    protected $fillable = [
        'user_id',
        'company_id',
        'workforce_member_id',
        'workforce_task_id',
        'runtime_profile_id',
        'source_extension',
        'capability',
        'capability_variant',
        'vertical',
        'workflow_ref',
        'trace_id',
        'correlation_id',
        'causation_id',
        'channel_id',
        'conversation_id',
        'workflow_run_id',
        'direction',
        'sender_id',
        'content',
        'raw_payload',
        'status',
    ];

    protected $casts = [
        'raw_payload' => 'array',
    ];

    public function channel(): BelongsTo
    {
        return $this->belongsTo(AIAgentChannel::class, 'channel_id');
    }

    public function conversation(): BelongsTo
    {
        return $this->belongsTo(AIAgentConversation::class, 'conversation_id');
    }

    public function workflowRun(): BelongsTo
    {
        return $this->belongsTo(AIAgentWorkflowRun::class, 'workflow_run_id');
    }
}
