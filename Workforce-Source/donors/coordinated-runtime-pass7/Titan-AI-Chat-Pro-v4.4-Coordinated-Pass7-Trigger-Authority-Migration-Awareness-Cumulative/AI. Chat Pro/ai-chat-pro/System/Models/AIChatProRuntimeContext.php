<?php

declare(strict_types=1);

namespace App\Extensions\AIChatPro\System\Models;

use App\Extensions\AIChatPro\System\Runtime\RuntimeIdentity;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

final class AIChatProRuntimeContext extends Model
{
    protected $table = 'ext_ai_chat_pro_runtime_contexts';
    protected $guarded = [];

    public function scopeForCompany(Builder $query, int $companyId): Builder
    {
        return $query->where('company_id', $companyId);
    }

    public function toRuntimeIdentity(): RuntimeIdentity
    {
        return RuntimeIdentity::fromArray([
            'company_id' => $this->company_id,
            'user_id' => $this->user_id,
            'workforce_member_id' => $this->workforce_member_id,
            'workforce_role_id' => $this->workforce_role_id,
            'workforce_task_id' => $this->workforce_task_id,
            'runtime_profile_id' => $this->runtime_profile_id,
            'conversation_id' => (string) $this->chat_id,
            'channel_id' => $this->channel_id,
            'source_extension' => $this->source_extension,
            'capability' => $this->capability,
            'capability_variant' => $this->capability_variant,
            'vertical' => $this->vertical,
            'workflow_ref' => $this->workflow_ref,
            'trace_id' => $this->trace_id,
            'correlation_id' => $this->correlation_id,
            'causation_id' => $this->causation_id,
        ]);
    }
}
