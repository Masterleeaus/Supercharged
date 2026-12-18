<?php

declare(strict_types=1);

namespace App\Extensions\Chatbot\System\Contracts;

use App\Extensions\Chatbot\System\Models\Chatbot;
use App\Extensions\Chatbot\System\ValueObjects\ChatbotSurfaceProfile;

interface ChatbotSurfaceProfileResolver
{
    public function forChatbot(Chatbot $chatbot): ChatbotSurfaceProfile;
}
