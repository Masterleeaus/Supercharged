<?php

return [
    'version' => '6.14.0',



    'coordinated_platform' => [
        'plan_id' => '6bb234ac-d390-4a3f-8be2-666f5dec8a81',
        'role' => 'primary-ui',
        'primary_ui' => true,
        'organisational_authority' => 'titan-ai-workforce',
        'intelligence_runtime' => 'titan-agent-runtime',
        'advanced_workspace' => 'ai-chat-pro',
        'consequential_execution_authority' => false,
        'agent_runtime_protocol' => 'titan.agent-runtime/1',
        'agent_runtime_transport' => 'titan.agent-runtime.transport/1',
        'direct_runtime_invocation' => false,
        'business_trigger_authority' => 'titan_signal_workforce',
        'direct_trigger_execution_authority' => false,
        'channel_conversation_path' => 'lightweight_runtime_allowed',
        'surfaces' => [
            'customer' => ['profile_id' => 'titan-hub', 'product' => 'Titan Hub', 'audience' => 'customer', 'workforce_route' => 'customer-service', 'primary_ui' => true, 'runtime_profile_binding' => 'workforce-selected'],
            'business' => ['profile_id' => 'titan-bos', 'product' => 'Titan BOS', 'audience' => 'business', 'workforce_route' => 'management', 'primary_ui' => true, 'runtime_profile_binding' => 'workforce-selected'],
            'worker' => ['profile_id' => 'titan-go', 'product' => 'Titan Go', 'audience' => 'worker', 'workforce_route' => 'operations', 'primary_ui' => true, 'runtime_profile_binding' => 'workforce-selected'],
        ],
    ],

    'avatars' => ['avatar-1.png','avatar-2.png','avatar-3.png','avatar-4.png','avatar-5.png'],
    'notification_enabled' => env('CHATBOT_NOTIFICATION_ENABLED', true),

    'provisioned_agents' => [
        [
            'title' => 'Titan Hub',
            'bot_type' => 'customer',
            'active' => true,
            'instructions' => 'Help customers and leads using only customer-safe business information, approved knowledge and capabilities configured for this bot.',
            'navigation_enabled' => true,
            'settings_menu_enabled' => true,
            'navigation_links' => [],
        ],
        [
            'title' => 'Titan BOS',
            'bot_type' => 'business',
            'active' => true,
            'instructions' => 'Help the authenticated owner or manager operate the company using only the business capabilities, authority and company context configured for this bot.',
            'navigation_enabled' => true,
            'settings_menu_enabled' => true,
            'navigation_links' => [],
        ],
        [
            'title' => 'Titan Go',
            'bot_type' => 'worker',
            'active' => true,
            'instructions' => 'Help authenticated workers perform assigned work using only the worker-safe capabilities, job context and company information configured for this bot.',
            'navigation_enabled' => true,
            'settings_menu_enabled' => true,
            'navigation_links' => [],
        ],
    ],

    'tenancy' => [
        // Ordered trusted active-company attributes used by current/legacy Titan hosts.
        // user_id is never a tenant fallback.
        'user_company_columns' => ['active_company_id', 'current_company_id', 'company_id'],
        'membership_table' => env('CHATBOT_COMPANY_MEMBERSHIP_TABLE'),
        'membership_user_column' => env('CHATBOT_COMPANY_MEMBERSHIP_USER_COLUMN', 'user_id'),
        'membership_company_column' => env('CHATBOT_COMPANY_MEMBERSHIP_COMPANY_COLUMN', 'company_id'),
    ],

    'authorization' => [
        'owner_markers' => ['is_admin', 'role', 'type'],
        'platform_admin_markers' => ['is_admin', 'role', 'type'],
        'legacy_company_member_fallback' => (bool) env('CHATBOT_LEGACY_COMPANY_MEMBER_FALLBACK', false),
    ],

    'generation' => [
        'use_titan_ai' => (bool) env('CHATBOT_USE_TITAN_AI', true),
        'native_fallback' => (bool) env('CHATBOT_NATIVE_AI_FALLBACK', true),
    ],

    'integrations' => [
        'titan_ai' => [
            'enabled' => (bool) env('CHATBOT_TITAN_AI_ENABLED', true),
            'required' => (bool) env('CHATBOT_TITAN_AI_REQUIRED', false),
            'public_capabilities' => [
                'chatbot.ecommerce.customer.read',
                'chatbot.crm.customer.safe',
            ],
        ],
        'interaction_engine' => [
            'enabled' => (bool) env('CHATBOT_INTERACTION_ENGINE_ENABLED', true),
            'allowed_capability_prefixes' => ['chatbot.', 'crm.'],
            // Public wizards are exact allowlist only; empty means fail closed.
            'public_wizard_capabilities' => [],
        ],
        'crm' => [
            'enabled' => (bool) env('CHATBOT_CRM_ENABLED', true),
            // CRM 1.1 still resolves some records through chatbot.user_id. Keep this
            // false until a company-tenancy CRM release has been host-certified.
            'legacy_user_tenant_compatibility' => (bool) env('CHATBOT_CRM_LEGACY_USER_TENANT_COMPATIBILITY', false),
        ],
        'titan_connect' => [
            'enabled' => (bool) env('CHATBOT_TITAN_CONNECT_ENABLED', true),
        ],
        'titan_builder' => [
            'enabled' => (bool) env('CHATBOT_TITAN_BUILDER_ENABLED', true),
        ],
    ],

    'provisioning' => [
        'max_websites_per_update' => 20,
        'max_text_items_per_update' => 50,
        'max_qa_items_per_update' => 100,
        'max_file_kb' => 20480,
    ],

    'voice' => [
        'default_provider' => env('CHATBOT_VOICE_DEFAULT_PROVIDER', 'elevenlabs'),
        'providers' => [
            'elevenlabs' => [
                'api_key' => env('CHATBOT_ELEVENLABS_API_KEY', ''),
                'signed_url_endpoint' => env('CHATBOT_ELEVENLABS_SIGNED_URL_ENDPOINT', 'https://api.elevenlabs.io/v1/convai/conversation/get-signed-url'),
                'request_timeout_seconds' => (int) env('CHATBOT_ELEVENLABS_REQUEST_TIMEOUT_SECONDS', 10),
                'webhook_secret' => env('CHATBOT_ELEVENLABS_WEBHOOK_SECRET', ''),
                'webhook_tolerance_seconds' => (int) env('CHATBOT_ELEVENLABS_WEBHOOK_TOLERANCE_SECONDS', 300),
            ],
        ],
    ],

    'security' => [
        'media_allowed_extensions' => ['jpg','jpeg','png','gif','webp','mp4','avi','mov','wmv','flv','webm','mp3','wav','m4a','pdf','doc','docx','xls','xlsx'],
        'training_allowed_extensions' => ['pdf','txt','json','csv','xls','xlsx'],
        'training_max_kb' => 20480,
        'internal_access_token_ttl_seconds' => (int) env('CHATBOT_INTERNAL_ACCESS_TOKEN_TTL_SECONDS', 600),
        'crawler' => [
            'max_pages' => 30,
            'max_redirects' => 5,
            'max_response_bytes' => 2_000_000,
            'timeout_seconds' => 10,
        ],
    ],
];
