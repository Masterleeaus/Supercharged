<?php

declare(strict_types=1);

namespace App\Extensions\Chatbot\System\Capabilities;

final class ChatbotPlatformCapabilities
{
    public const EXECUTABLE = [
        'chatbot.identity.read', 'chatbot.identity.update',
        'chatbot.knowledge.read', 'chatbot.knowledge.website.add', 'chatbot.knowledge.file.add', 'chatbot.knowledge.text.add', 'chatbot.knowledge.qa.add', 'chatbot.knowledge.remove',
        'chatbot.capabilities.read', 'chatbot.capabilities.update',
        'chatbot.experience.read', 'chatbot.experience.update',
        'chatbot.handoff.read', 'chatbot.handoff.update',
        'chatbot.channels.read', 'chatbot.channels.associate',
        'chatbot.preview', 'chatbot.activate',
        'chatbot.conversation.read', 'chatbot.conversation.send', 'chatbot.conversation.handoff',
    ];

    public const INTEGRATION = [
        'chatbot.company-tenancy', 'chatbot.provisioning', 'chatbot.knowledge',
        'chatbot.customer-conversations', 'chatbot.handoff', 'chatbot.titanai',
        'chatbot.interaction-engine', 'chatbot.titan-connect', 'chatbot.crm',
        'chatbot.titan-builder', 'chatbot.onboarding-configurable',
        'chatbot.primary-ui', 'chatbot.workforce-surface', 'chatbot.agent-runtime-aware',
    ];

    public static function all(): array
    {
        return array_values(array_unique([...self::EXECUTABLE, ...self::INTEGRATION]));
    }
}
