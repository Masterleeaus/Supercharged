<?php

declare(strict_types=1);

namespace App\Extensions\Chatbot\System\Contracts;

use App\Extensions\Chatbot\System\Models\Chatbot;
use App\Extensions\Chatbot\System\Models\ChatbotConversation;
use App\Extensions\Chatbot\System\ValueObjects\ChatbotRuntimeIdentity;
use Illuminate\Contracts\Auth\Authenticatable;

interface ChatbotRuntimeIdentityResolver
{
    public function forConversation(Chatbot $chatbot, ChatbotConversation $conversation, ?Authenticatable $actor = null): ChatbotRuntimeIdentity;
}
