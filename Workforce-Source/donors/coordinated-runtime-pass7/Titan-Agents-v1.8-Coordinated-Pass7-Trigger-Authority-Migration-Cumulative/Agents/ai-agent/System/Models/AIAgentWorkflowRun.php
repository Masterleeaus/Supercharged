<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Models;

use App\Extensions\AIAgent\System\Runtime\HasRuntimeIdentity;
use App\Extensions\AIAgent\System\Enums\WorkflowRunStatusEnum;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AIAgentWorkflowRun extends Model
{
    use HasRuntimeIdentity;

    protected $table = 'ext_ai_agent_workflow_runs';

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
        'workflow_id',
        'status',
        'trigger_data',
        'steps_output',
        'error_message',
        'started_at',
        'completed_at',
    ];

    protected $casts = [
        'status'       => WorkflowRunStatusEnum::class,
        'trigger_data' => 'array',
        'steps_output' => 'array',
        'started_at'   => 'datetime',
        'completed_at' => 'datetime',
    ];

    public function workflow(): BelongsTo
    {
        return $this->belongsTo(AIAgentWorkflow::class, 'workflow_id');
    }
}
