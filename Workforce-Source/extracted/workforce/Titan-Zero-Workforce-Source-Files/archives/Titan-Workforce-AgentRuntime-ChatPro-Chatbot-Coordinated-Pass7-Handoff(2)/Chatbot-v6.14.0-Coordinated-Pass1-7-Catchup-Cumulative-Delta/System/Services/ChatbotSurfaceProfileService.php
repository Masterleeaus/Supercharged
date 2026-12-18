<?php

declare(strict_types=1);

namespace App\Extensions\Chatbot\System\Services;

use App\Extensions\Chatbot\System\Contracts\ChatbotCompanyContextResolver;
use App\Extensions\Chatbot\System\Contracts\ChatbotSurfaceProfileResolver;
use App\Extensions\Chatbot\System\Models\Chatbot;
use App\Extensions\Chatbot\System\ValueObjects\ChatbotSurfaceProfile;
use Illuminate\Auth\Access\AuthorizationException;
use InvalidArgumentException;

final class ChatbotSurfaceProfileService implements ChatbotSurfaceProfileResolver
{
    public function __construct(private readonly ChatbotCompanyContextResolver $companies) {}

    public function forChatbot(Chatbot $chatbot): ChatbotSurfaceProfile
    {
        $companyId = $this->companies->forChatbot($chatbot);
        $chatbotId = (int) $chatbot->getKey();
        if ($chatbotId < 1) throw new AuthorizationException('Persisted Chatbot is required for a surface profile.');

        $type = strtolower(trim((string) ($chatbot->getAttribute('bot_type') ?: 'customer')));
        if (! in_array($type, ['customer', 'business', 'worker'], true)) {
            throw new InvalidArgumentException('Unknown Titan Chatbot surface audience.');
        }
        $config = (array) config("chatbot.coordinated_platform.surfaces.{$type}", []);
        $id = trim((string) ($config['profile_id'] ?? ''));
        $product = trim((string) ($config['product'] ?? Chatbot::canonicalProductTitle($type)));
        $audience = trim((string) ($config['audience'] ?? $type));
        $route = trim((string) ($config['workforce_route'] ?? ''));
        if ($id === '' || $route === '') throw new InvalidArgumentException('Titan Chatbot surface profile configuration is incomplete.');
        if ($audience !== $type) throw new InvalidArgumentException('Titan Chatbot surface profile audience does not match bot_type.');

        return new ChatbotSurfaceProfile(
            companyId: $companyId,
            chatbotId: $chatbotId,
            id: $id,
            product: $product,
            audience: $audience,
            workforceRoute: $route,
            primaryUi: (bool) ($config['primary_ui'] ?? true),
        );
    }
}
