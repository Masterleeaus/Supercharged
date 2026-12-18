<?php

declare(strict_types=1);

namespace App\Extensions\Chatbot\System\Services;

use App\Extensions\Chatbot\System\Contracts\ChatbotCompanyContextResolver;
use App\Extensions\Chatbot\System\Contracts\ChatbotRuntimeIdentityResolver;
use App\Extensions\Chatbot\System\Models\Chatbot;
use App\Extensions\Chatbot\System\Models\ChatbotConversation;
use App\Extensions\Chatbot\System\ValueObjects\ChatbotRuntimeIdentity;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Str;

final class ChatbotRuntimeIdentityService implements ChatbotRuntimeIdentityResolver
{
    public function __construct(private readonly ChatbotCompanyContextResolver $companies) {}

    public function forConversation(Chatbot $chatbot, ChatbotConversation $conversation, ?Authenticatable $actor = null): ChatbotRuntimeIdentity
    {
        $companyId = $this->companies->forChatbot($chatbot);
        $conversationCompanyId = (int) $conversation->getAttribute('company_id');
        if ($conversationCompanyId < 1 || $conversationCompanyId !== $companyId) {
            throw new AuthorizationException('Cross-company or unbound Chatbot conversation runtime identity denied.');
        }
        if ((int) $conversation->getAttribute('chatbot_id') !== (int) $chatbot->getKey()) {
            throw new AuthorizationException('Conversation does not belong to the requested Chatbot.');
        }
        $userId = null;
        if ($actor !== null) {
            if ($this->companies->forActor($actor) !== $companyId) throw new AuthorizationException('Cross-company Chatbot runtime actor denied.');
            $key=$actor->getAuthIdentifier();
            $userId=is_numeric($key) && (int)$key>0 ? (int)$key : null;
        }
        $channel = $conversation->getAttribute('chatbot_channel_id') ?: $conversation->getAttribute('chatbot_channel');
        $trace=(string) Str::uuid();
        return new ChatbotRuntimeIdentity(
            companyId: $companyId,
            userId: $userId,
            workforceMemberId: null,
            workforceRoleId: null,
            workforceTaskId: null,
            runtimeProfileId: null,
            conversationId: (string) $conversation->getKey(),
            channelId: $channel !== null ? (string) $channel : null,
            sourceExtension: 'chatbot',
            capability: 'chatbot.conversation.route',
            capabilityVariant: (string) ($chatbot->getAttribute('bot_type') ?: 'customer'),
            vertical: null,
            workflowRef: null,
            traceId: $trace,
            correlationId: $trace,
            causationId: null,
        );
    }
}
