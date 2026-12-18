<?php

declare(strict_types=1);

namespace App\Extensions\AIChatPro\System\Runtime;

/**
 * AI Chat Pro is an advanced secondary conversation workspace. This surface
 * profile can guide Workforce routing but never selects an employee runtime profile.
 */
final readonly class ConversationSurfaceProfile
{
    public const ID = 'ai-chat-pro-advanced';

    /** @return array<string,mixed> */
    public function toArray(): array
    {
        return [
            'surface_profile_id' => self::ID,
            'product' => 'AI Chat Pro',
            'surface_role' => 'advanced-workspace',
            'primary_ui' => false,
            'workforce_route' => 'advanced-workspace',
            'runtime_profile_id' => null,
            'runtime_profile_binding' => 'workforce-selected',
            'execution_authority' => 'none',
            'features' => ['deep-research', 'file-chat', 'connectors', 'advanced-conversation'],
        ];
    }
}
