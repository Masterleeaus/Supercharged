<?php

declare(strict_types=1);

namespace App\Extensions\Chatbot\System\Services;

use App\Extensions\Chatbot\System\Capabilities\ChatbotPlatformCapabilities;
use App\Extensions\Chatbot\System\Contracts\ChatbotBuilderIntegrationGateway;
use App\Extensions\Chatbot\System\Contracts\ChatbotConnectGateway;
use App\Extensions\Chatbot\System\Contracts\ChatbotInteractionGateway;
use App\Extensions\Chatbot\System\Contracts\ChatbotSurfaceProfileResolver;
use App\Extensions\Chatbot\System\Models\Chatbot;
use Illuminate\Contracts\Auth\Authenticatable;

final class ChatbotPlatformStatusService
{
    private const TITAN_AI_RUNTIME = 'App\\Extensions\\TitanAI\\System\\TitanAI\\Contracts\\TitanAIRuntimeContract';
    private const CRM_CHATBOT_SERVICE = 'App\\Extensions\\Crm\\System\\Integrations\\Chatbot\\CrmChatbotToolService';

    public function __construct(
        private readonly ChatbotCompanyContextService $companies,
        private readonly ChatbotAuthorizationService $authorization,
        private readonly ChatbotReadinessService $readiness,
        private readonly ChatbotInteractionGateway $interaction,
        private readonly ChatbotConnectGateway $connect,
        private readonly ChatbotBuilderIntegrationGateway $builder,
        private readonly AgentRuntimeDiscoveryService $agentRuntime,
        private readonly ChatbotSurfaceProfileResolver $surfaceProfiles,
    ) {}

    /** @return array<string,mixed> */
    public function forActor(Authenticatable $actor): array
    {
        $companyId = $this->companies->forActor($actor);
        $this->authorization->authorize($actor, 'chatbot.configure');

        $titanAi = (bool) config('chatbot.integrations.titan_ai.enabled', true)
            && interface_exists(self::TITAN_AI_RUNTIME)
            && app()->bound(self::TITAN_AI_RUNTIME);
        $nativeFallback = (bool) config('chatbot.generation.native_fallback', true);
        $crmInstalled = class_exists(self::CRM_CHATBOT_SERVICE);
        $crmEnabled = (bool) config('chatbot.integrations.crm.enabled', true);
        $crmLegacyCompatibility = (bool) config('chatbot.integrations.crm.legacy_user_tenant_compatibility', false);

        $managed = Chatbot::query()
            ->where('company_id', $companyId)
            ->where('is_system_managed', true)
            ->whereIn('provisioned_slot', [1, 2, 3])
            ->orderBy('provisioned_slot')
            ->get()
            ->map(fn (Chatbot $chatbot): array => [
                'uuid' => (string) $chatbot->uuid,
                'slot' => (int) $chatbot->provisioned_slot,
                'title' => Chatbot::canonicalProductTitle((string) ($chatbot->bot_type ?? 'customer')),
                'bot_type' => (string) ($chatbot->bot_type ?? 'customer'),
                'surface_profile' => $this->surfaceProfiles->forChatbot($chatbot)->toArray(),
                'active' => (bool) $chatbot->active,
                'readiness' => $this->readiness->report($chatbot),
            ])
            ->values()
            ->all();

        return [
            'company_id' => $companyId,
            'extension' => [
                'name' => 'Chatbot',
                'version' => (string) config('chatbot.version', '6.10.0'),
                'managed_slots' => 3,
            ],
            'capabilities' => ChatbotPlatformCapabilities::all(),
            'platform_role' => [
                'primary_ui' => true,
                'surfaces' => [
                    'Titan Hub' => 'titan-hub',
                    'Titan BOS' => 'titan-bos',
                    'Titan Go' => 'titan-go',
                ],
                'surface_profile_authority' => 'chatbot-presentation-routing-only',
                'runtime_profile_authority' => 'titan-ai-workforce',
                'workforce_authority' => 'titan-ai-workforce',
                'runtime_authority' => 'titan-agent-runtime',
                'direct_runtime_invocation' => false,
                'business_trigger_authority' => 'titan_signal_workforce',
                'direct_trigger_execution_authority' => false,
                'channel_conversation_path' => 'lightweight_runtime_allowed',
            ],
            'integrations' => [
                'agent_runtime' => $this->agentRuntime->descriptor(),
                'titan_ai' => [
                    'installed' => interface_exists(self::TITAN_AI_RUNTIME),
                    'available' => $titanAi,
                    'native_fallback' => $nativeFallback,
                    'status' => $titanAi ? 'ready' : ($nativeFallback ? 'warning' : 'blocked'),
                ],
                'interaction_engine' => $this->availability($this->interaction->available()),
                'titan_connect' => $this->availability($this->connect->available()),
                'titan_builder' => $this->availability($this->builder->available()),
                'crm' => [
                    'installed' => $crmInstalled,
                    'enabled' => $crmEnabled,
                    'available' => $crmInstalled && $crmEnabled && $crmLegacyCompatibility,
                    'company_tenancy_certified' => false,
                    'status' => !$crmInstalled || !$crmEnabled ? 'unavailable' : ($crmLegacyCompatibility ? 'warning' : 'blocked'),
                    'reason' => $crmInstalled && $crmEnabled
                        ? 'The available CRM 1.1 Chatbot bridge is not company-tenancy certified; live CRM tools remain fail-closed pending CRM 1.2 host certification.'
                        : null,
                ],
            ],
            'managed_chatbots' => $managed,
        ];
    }

    /** @return array{available:bool,status:string} */
    private function availability(bool $available): array
    {
        return ['available' => $available, 'status' => $available ? 'ready' : 'unavailable'];
    }
}
