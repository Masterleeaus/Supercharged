<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime\Services;

use App\Extensions\AIAgent\System\Enums\ChannelEnum;
use App\Extensions\AIAgent\System\Models\AIAgentChannel;
use App\Extensions\AIAgent\System\Models\AIAgentConversation;
use App\Extensions\AIAgent\System\Models\AIAgentMessage;
use App\Extensions\AIAgent\System\Runtime\Contracts\RuntimeRequest;
use Illuminate\Support\Carbon;

final class RuntimeConversationStore
{
    public function resolve(RuntimeRequest $request): AIAgentConversation
    {
        $identity = $request->identity;
        $channel = AIAgentChannel::query()->firstOrCreate(
            [
                'company_id' => $identity->companyId,
                'workforce_member_id' => $identity->workforceMemberId,
                'runtime_profile_id' => $identity->runtimeProfileId,
                'type' => ChannelEnum::MagicAi->value,
                'name' => 'Titan Agent Runtime',
            ],
            [
                'user_id' => $identity->userId,
                'credentials' => null,
                'is_active' => true,
            ],
        );

        $senderId = $identity->conversationId !== null
            ? 'runtime:' . $identity->conversationId
            : 'workforce-task:' . $identity->workforceTaskId;

        return AIAgentConversation::query()->firstOrCreate(
            ['channel_id' => $channel->getKey(), 'sender_id' => $senderId],
            [
                'user_id' => $identity->userId,
                'company_id' => $identity->companyId,
                'workforce_member_id' => $identity->workforceMemberId,
                'workforce_task_id' => $identity->workforceTaskId,
                'runtime_profile_id' => $identity->runtimeProfileId,
                'source_extension' => $identity->sourceExtension,
                'capability' => $identity->capability,
                'capability_variant' => $identity->capabilityVariant,
                'vertical' => $identity->vertical,
                'workflow_ref' => $identity->workflowRef,
                'trace_id' => $identity->traceId,
                'correlation_id' => $identity->correlationId,
                'causation_id' => $identity->causationId,
                'last_message_at' => Carbon::now(),
            ],
        );
    }

    /** @return array<int,array{role:string,content:string}> */
    public function history(AIAgentConversation $conversation, int $turns): array
    {
        if ($turns < 1) {
            return [];
        }
        return AIAgentMessage::query()
            ->where('conversation_id', $conversation->getKey())
            ->whereIn('direction', ['inbound', 'outbound'])
            ->latest('id')
            ->limit($turns * 2)
            ->get()
            ->reverse()
            ->map(static fn (AIAgentMessage $message): array => [
                'role' => $message->direction === 'inbound' ? 'user' : 'assistant',
                'content' => (string) $message->content,
            ])
            ->values()
            ->all();
    }

    /** @param array<string,mixed> $rawPayload */
    public function record(AIAgentConversation $conversation, string $direction, string $content, string $runUuid, array $rawPayload = []): AIAgentMessage
    {
        $message = AIAgentMessage::query()->create([
            'channel_id' => $conversation->channel_id,
            'conversation_id' => $conversation->getKey(),
            'direction' => $direction,
            'sender_id' => $conversation->sender_id,
            'content' => $content,
            'raw_payload' => $rawPayload + ['runtime_run_uuid' => $runUuid],
            'status' => 'completed',
        ]);
        $conversation->forceFill(['last_message_at' => Carbon::now()])->save();
        return $message;
    }
}
