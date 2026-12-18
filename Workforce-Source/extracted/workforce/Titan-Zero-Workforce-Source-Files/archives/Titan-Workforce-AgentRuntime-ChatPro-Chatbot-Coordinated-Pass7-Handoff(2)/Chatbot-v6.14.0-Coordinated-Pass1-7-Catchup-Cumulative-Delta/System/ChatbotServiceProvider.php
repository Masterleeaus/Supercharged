<?php

declare(strict_types=1);

namespace App\Extensions\Chatbot\System;

use App\Domains\Marketplace\Contracts\ExtensionRegisterKeyProviderInterface;
use App\Extensions\Chatbot\System\Http\Controllers\Api\ChatbotApplicationController;
use App\Extensions\Chatbot\System\Http\Controllers\Api\ChatbotInteractionController;
use App\Extensions\Chatbot\System\Http\Controllers\Api\ChatbotProvisioningController;
use App\Extensions\Chatbot\System\Http\Controllers\Api\ChatbotPlatformStatusController;
use App\Extensions\Chatbot\System\Http\Controllers\Api\ChatbotFrameController;
use App\Extensions\Chatbot\System\Http\Controllers\Api\ChatbotVoiceSessionController;
use App\Extensions\Chatbot\System\Http\Controllers\Api\ChatbotVoiceWebhookController;
use App\Extensions\Chatbot\System\Http\Controllers\AvatarController;
use App\Extensions\Chatbot\System\Http\Controllers\ChatbotAnalyticsController;
use App\Extensions\Chatbot\System\Http\Controllers\ChatbotCannedResponseController;
use App\Extensions\Chatbot\System\Http\Controllers\ChatbotController;
use App\Extensions\Chatbot\System\Http\Controllers\ChatbotCustomerController;
use App\Extensions\Chatbot\System\Http\Controllers\ChatbotKnowledgeBaseArticleController;
use App\Extensions\Chatbot\System\Http\Controllers\ChatbotMultiChannelController;
use App\Extensions\Chatbot\System\Http\Controllers\ChatbotTrainController;
use App\Extensions\Chatbot\System\Http\Controllers\ChatbotVoiceProviderController;
use App\Extensions\Chatbot\System\Http\Controllers\StaffInbox\StaffInboxController;
use App\Extensions\Chatbot\System\Http\Middleware\EnsureChatbotIsActive;
use App\Extensions\Chatbot\System\Http\Middleware\EnsureChatbotAudienceAccess;
use App\Extensions\Chatbot\System\Http\Middleware\LanguageMiddleware;
use App\Extensions\Chatbot\System\Models\Chatbot;
use App\Extensions\Chatbot\System\Models\ChatbotCannedResponse;
use App\Extensions\Chatbot\System\Models\ChatbotCustomer;
use App\Extensions\Chatbot\System\Models\ChatbotKnowledgeBaseArticle;
use App\Extensions\Chatbot\System\Policies\ChatbotCannedResponsePolicy;
use App\Extensions\Chatbot\System\Contracts\OutboundChannelGatewayContract;
use App\Extensions\Chatbot\System\Policies\ChatbotCustomerPolicy;
use App\Extensions\Chatbot\System\Policies\ChatbotKnowledgeBaseArticlePolicy;
use App\Extensions\Chatbot\System\Policies\ChatbotPolicy;
use App\Extensions\Chatbot\System\Services\Voice\ElevenLabsVoiceProvider;
use App\Extensions\Chatbot\System\Services\Voice\ElevenLabsWebhookSignatureVerifier;
use App\Extensions\Chatbot\System\Services\Voice\VoiceProviderManager;
use App\Helpers\Classes\Helper;
use App\Http\Middleware\CheckTemplateTypeAndPlan;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Routing\Router;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\ServiceProvider;

class ChatbotServiceProvider extends ServiceProvider implements ExtensionRegisterKeyProviderInterface
{
    public function register(): void
    {
        $this->registerConfig();

        $this->app->singleton(VoiceProviderManager::class, function ($app) {
            return new VoiceProviderManager([
                $app->make(ElevenLabsVoiceProvider::class),
            ]);
        });

        $this->app->singleton(ElevenLabsWebhookSignatureVerifier::class, function () {
            return new ElevenLabsWebhookSignatureVerifier(
                (string) config('chatbot.voice.providers.elevenlabs.webhook_secret', ''),
                (int) config('chatbot.voice.providers.elevenlabs.webhook_tolerance_seconds', 300),
            );
        });

        $this->app->singleton(\App\Extensions\Chatbot\System\Contracts\ChatbotCompanyContextResolver::class, \App\Extensions\Chatbot\System\Services\ChatbotCompanyContextService::class);
        $this->app->singleton(\App\Extensions\Chatbot\System\Contracts\ChatbotRuntimeIdentityResolver::class, \App\Extensions\Chatbot\System\Services\ChatbotRuntimeIdentityService::class);
        $this->app->singleton(\App\Extensions\Chatbot\System\Contracts\ChatbotSurfaceProfileResolver::class, \App\Extensions\Chatbot\System\Services\ChatbotSurfaceProfileService::class);
        $this->app->alias(\App\Extensions\Chatbot\System\Contracts\ChatbotSurfaceProfileResolver::class, 'titan.chatbot.surface-profile/1');
        $this->app->singleton(\App\Extensions\Chatbot\System\Services\AgentRuntimeDiscoveryService::class);
        $this->app->singleton(\App\Extensions\Chatbot\System\Contracts\ChatbotCrmGateway::class, \App\Extensions\Chatbot\System\Integrations\Crm\CrmChatbotCapabilityAdapter::class);
        $this->app->singleton(\App\Extensions\Chatbot\System\Contracts\ChatbotConnectGateway::class, \App\Extensions\Chatbot\System\Integrations\TitanConnect\TitanConnectChatbotAdapter::class);
        $this->app->singleton(\App\Extensions\Chatbot\System\Contracts\ChatbotInteractionGateway::class, \App\Extensions\Chatbot\System\Integrations\InteractionEngine\TitanInteractionEngineAdapter::class);
        $this->app->singleton(\App\Extensions\Chatbot\System\Contracts\ChatbotBuilderIntegrationGateway::class, \App\Extensions\Chatbot\System\Integrations\TitanBuilder\TitanBuilderChatbotAdapter::class);
        $this->app->singleton(\App\Extensions\Chatbot\System\Contracts\ChatbotProvisioningGateway::class, \App\Extensions\Chatbot\System\Provisioning\ChatbotProvisioningGatewayService::class);
        $this->app->singleton(\App\Extensions\Chatbot\System\Contracts\ChatbotGenerationGateway::class, \App\Extensions\Chatbot\System\Services\Generation\FailoverChatbotGenerationGateway::class);
        $this->app->singleton(OutboundChannelGatewayContract::class, \App\Extensions\Chatbot\System\Integrations\TitanConnect\TitanConnectOutboundChannelGateway::class);
    }

    public function boot(Kernel $kernel): void
    {
        $this->registerTranslations()
            ->registerViews()
            ->registerRoutes()
            ->registerMigrations()
            ->publishAssets()
            ->registerPolicies()
            ->registerCommand();

        $this->registerOptionalPlatformIntegrations();
    }

    public function registerPolicies(): self
    {
        Gate::policy(Chatbot::class, ChatbotPolicy::class);
        Gate::policy(ChatbotKnowledgeBaseArticle::class, ChatbotKnowledgeBaseArticlePolicy::class);
        Gate::policy(ChatbotCannedResponse::class, ChatbotCannedResponsePolicy::class);
        Gate::policy(ChatbotCustomer::class, ChatbotCustomerPolicy::class);

        return $this;
    }

    public function registerCommand(): static
    {
        if (Helper::appIsDemo()) {
            $this->commands([
                Console\Commands\ClearDemoModeCommand::class,
            ]);

            //            if ($this->app->runningInConsole()) {
            //                $this->app->booted(function () {
            //                    $schedule = $this->app->make(Schedule::class);
            //                    $schedule->command('app:clear-chatbot-demo-mode')->everyMinute();
            //                });
            //            }
        }

        return $this;
    }

    public function publishAssets(): static
    {
        $assets = [];

        foreach ([
            __DIR__ . '/../resources/assets/js' => public_path('vendor/chatbot/js'),
            __DIR__ . '/../resources/assets/images' => public_path('vendor/chatbot/images'),
            __DIR__ . '/../resources/assets/icons' => public_path('vendor/chatbot/icons'),
        ] as $source => $destination) {
            if (is_dir($source)) {
                $assets[$source] = $destination;
            }
        }

        if ($assets !== []) {
            $this->publishes($assets, 'chatbot-assets');
        }

        return $this;
    }

    public function registerConfig(): static
    {
        $config = __DIR__ . '/../config/chatbot.php';

        if (is_file($config)) {
            $this->mergeConfigFrom($config, $this->registerKey());
        }

        return $this;
    }

    protected function registerTranslations(): static
    {
        $translations = __DIR__ . '/../resources/lang';

        if (is_dir($translations)) {
            $this->loadTranslationsFrom($translations, $this->registerKey());
        }

        return $this;
    }

    public function registerViews(): static
    {
        $views = __DIR__ . '/../resources/views';

        if (is_dir($views)) {
            $this->loadViewsFrom($views, $this->registerKey());
        }

        return $this;
    }

    public function registerMigrations(): static
    {
        $migrations = __DIR__ . '/../database/migrations';

        if (is_dir($migrations)) {
            $this->loadMigrationsFrom($migrations);
        }

        return $this;
    }

    private function registerRoutes(): static
    {
        $this->router()
            ->group([
                'middleware' => ['web', EnsureChatbotIsActive::class, EnsureChatbotAudienceAccess::class],
            ], function (Router $router) {
                $router
                    ->controller(ChatbotFrameController::class)
                    ->group(function (Router $router) {
                        $router->get('chatbot/{chatbot:uuid}/frame', 'frame')->name('chatbot.frame');
                    });
            })
            ->group([
                'middleware'     => ['api', LanguageMiddleware::class, EnsureChatbotIsActive::class, EnsureChatbotAudienceAccess::class],
                'prefix'         => 'api/v2/chatbot',
                'as'             => 'api.v2.chatbot.',
                'controller'     => ChatbotApplicationController::class,
            ], function (Router $router) {
                $router->get('{chatbot:uuid}', 'index')->name('index');
                $router->get('{chatbot:uuid}/articles', 'articles')->name('articles');
                $router->get('{chatbot:uuid}/articles/{id}/show', 'showArticles')->name('articles.show');
                $router->get('{chatbot:uuid}/session/{sessionId}', 'indexSession')->name('index.session');
                $router->post('{chatbot:uuid}/session/{sessionId}/conversation', 'conversionStore')->name('conversion.store');
                $router->post('{chatbot:uuid}/session/{sessionId}/conversation/connect', 'connectSupport')->name('conversion.connect.support');
                $router->get('{chatbot:uuid}/session/{sessionId}/conversation/{chatbotConversation}', 'conversion')->name('conversion.show');
                $router->get('{chatbot:uuid}/session/{sessionId}/conversation/{chatbotConversation}/messages', 'messages')->name('conversion.messages');
                $router->get('{chatbot:uuid}/session/{sessionId}/conversation/{chatbotConversation}/export', 'export')->name('conversion.export');
                $router->post('{chatbot:uuid}/session/{sessionId}/conversation/{chatbotConversation}/messages', 'storeMessage')->name('conversion.store.message');
                $router->post('{chatbot:uuid}/session/{sessionId}/conversation/{chatbotConversation}/messages/append', 'appendMessage')->name('conversion.store.message.append');
                $router->post('{chatbot:uuid}/session/{sessionId}/conversation/{chatbotConversation}/file', 'storeFile')->name('conversion.store.file');
                $router->post('{chatbot:uuid}/session/{sessionId}/conversation/{chatbotConversation}/review', 'review')->name('conversion.review');
                $router->post('{chatbot:uuid}/session/{sessionId}/send-email', 'sendEmail')->name('send-email.store');
                $router->post('{chatbot:uuid}/session/{sessionId}/enable-sound', 'enableSound')->name('enable-sound');
                $router->post('{chatbot:uuid}/session/{sessionId}/collect-email', 'collectEmail')->name('collect.email');
            })

            ->group([
                'middleware' => ['api', EnsureChatbotIsActive::class, EnsureChatbotAudienceAccess::class, 'throttle:10,1'],
                'prefix'     => 'api/v2/chatbot',
                'as'         => 'api.v2.chatbot.voice.',
                'controller' => ChatbotVoiceSessionController::class,
            ], function (Router $router) {
                $router->post('{chatbot:uuid}/session/{sessionId}/voice/session', 'start')->name('session');
                $router->post('{chatbot:uuid}/session/{sessionId}/voice/register', 'register')->name('register');
            })

            ->group([
                'middleware' => ['api', EnsureChatbotIsActive::class, EnsureChatbotAudienceAccess::class],
                'prefix'     => 'api/v2/chatbot',
                'as'         => 'api.v2.chatbot.',
                'controller' => ChatbotFrameController::class,
            ], function (Router $router) {
                $router->post('{chatbot:uuid}/session/{sessionId}/page-visit', 'recordPageVisit')->name('page-visit.store');
                $router->put('{chatbot:uuid}/session/{sessionId}/page-visit', 'leavePageVisit')->name('page-visit.leave');
            })


            ->group([
                'middleware' => ['api'],
                'prefix' => 'api/v2/chatbot/voice/webhooks',
                'as' => 'api.v2.chatbot.voice.webhooks.',
                'controller' => ChatbotVoiceWebhookController::class,
            ], function (Router $router) {
                $router->post('elevenlabs', 'elevenLabs')->name('elevenlabs');
            })

            ->group([
                'middleware' => ['api', 'auth', 'throttle:60,1'],
                'prefix' => 'api/titan/chatbot',
                'as' => 'api.titan.chatbot.',
            ], function (Router $route) {
                $route->get('platform-capabilities', [ChatbotPlatformStatusController::class, 'index'])->name('platform-capabilities');
                $route->get('managed', [ChatbotProvisioningController::class, 'managed'])->name('managed');
                $route->get('{slot}/configuration', [ChatbotProvisioningController::class, 'configuration'])->whereNumber('slot')->name('configuration');
                $route->patch('{slot}/identity', [ChatbotProvisioningController::class, 'identity'])->whereNumber('slot')->name('identity');
                $route->patch('{slot}/knowledge', [ChatbotProvisioningController::class, 'knowledge'])->whereNumber('slot')->name('knowledge');
                $route->post('{slot}/knowledge/file', [ChatbotProvisioningController::class, 'file'])->whereNumber('slot')->name('knowledge.file');
                $route->patch('{slot}/capabilities', [ChatbotProvisioningController::class, 'capabilities'])->whereNumber('slot')->name('capabilities');
                $route->patch('{slot}/experience', [ChatbotProvisioningController::class, 'experience'])->whereNumber('slot')->name('experience');
                $route->patch('{slot}/operations', [ChatbotProvisioningController::class, 'operations'])->whereNumber('slot')->name('operations');
                $route->post('{slot}/preview', [ChatbotProvisioningController::class, 'preview'])->whereNumber('slot')->name('preview');
                $route->get('{slot}/readiness', [ChatbotProvisioningController::class, 'readiness'])->whereNumber('slot')->name('readiness');
                $route->post('{slot}/approve', [ChatbotProvisioningController::class, 'approve'])->whereNumber('slot')->name('approve');
                $route->post('{slot}/activate', [ChatbotProvisioningController::class, 'activate'])->whereNumber('slot')->name('activate');
            })

            ->group([
                'middleware' => ['api', LanguageMiddleware::class, EnsureChatbotIsActive::class, EnsureChatbotAudienceAccess::class, 'throttle:30,1'],
                'prefix' => 'api/v2/chatbot',
                'as' => 'api.v2.chatbot.interaction.',
                'controller' => ChatbotInteractionController::class,
            ], function (Router $route) {
                $route->post('{chatbot:uuid}/session/{sessionId}/conversation/{conversationId}/interaction/start', 'start')->name('start');
                $route->post('{chatbot:uuid}/session/{sessionId}/conversation/{conversationId}/interaction/{interactionSessionId}', 'submit')->name('submit');
            })

            ->group([
                'middleware' => ['web', 'auth'],
            ], function (Router $route) {
                $route->controller(ChatbotMultiChannelController::class)
                    ->name('dashboard.chatbot-multi-channel.')
                    ->prefix('dashboard/chatbot-multi-channel')
                    ->group(function () {
                        Route::any('', 'index')->name('index');
                        Route::post('associate', 'associate')->name('associate');
                        Route::post('delete', 'delete')->name('delete');
                    });
                $route->group([
                    'prefix'         => 'dashboard/chatbot',
                    'as'             => 'dashboard.chatbot.',
                ], function (Router $router) {
                    $router->resource('knowledge-base-article', ChatbotKnowledgeBaseArticleController::class);
                    $router->resource('canned-response', ChatbotCannedResponseController::class);
                    $router->resource('chatbot-customer', ChatbotCustomerController::class)
                        ->only(['index', 'edit', 'update', 'destroy']);
                });
                $route
                    ->controller(StaffInboxController::class)
                    ->prefix('dashboard/chatbot/staff-inbox')
                    ->name('dashboard.chatbot.staff-inbox.')
                    ->group(function (Router $route) {
                        $route->get('', 'index')->name('index');
                        $route->get('conversations', 'conversations')->name('conversations');
                        $route->post('search', 'search')->name('search');
                        $route->get('notification', 'notification')->name('notification');
                        $route->get('canned-responses', 'cannedResponses')->name('canned-responses');
                        $route->get('history', 'history')->name('history');
                        $route->post('reply', 'reply')->name('reply');
                        $route->post('pin', 'pin')->name('pin');
                        $route->post('close', 'close')->name('close');
                        $route->post('reopen', 'reopen')->name('reopen');
                        $route->post('rename', 'rename')->name('rename');
                    });

                $route
                    ->controller(ChatbotAnalyticsController::class)
                    ->prefix('dashboard/chatbot/analytics')
                    ->name('dashboard.chatbot.analytics.')
                    ->group(function (Router $route) {
                        $route->get('', 'index')->name('index');
                    });
                $route
                    ->controller(ChatbotController::class)
                    ->prefix('dashboard/chatbot')
                    ->name('dashboard.chatbot.')
                    ->group(function (Router $route) {
                        $route->get('', 'index')
                            ->name('index')
                            ->middleware(CheckTemplateTypeAndPlan::class);
                        $route->get('settings', 'settings')->name('settings');
                        $route->post('settings/update', 'updateSettings')->name('settings.update');
                        $route->post('update', 'update')->name('update');

                        // conversation
                        $route->get('conversations', 'conversations')->name('conversations');
                        $route->get('conversations-with-paginate', 'conversationsWithPaginate')->name('conversations.with.paginate');
                        $route->post('conversations/search', 'searchConversation')->name('conversations.search');

                    });

                $route
                    ->controller(ChatbotVoiceProviderController::class)
                    ->prefix('dashboard/chatbot/{chatbot}/voice')
                    ->name('dashboard.chatbot.voice.')
                    ->group(function (Router $route) {
                        $route->get('voices', 'voices')->name('voices');
                        $route->post('sync', 'sync')->name('sync');
                    });
                $route
                    ->controller(ChatbotTrainController::class)
                    ->prefix('dashboard/chatbot/train')
                    ->name('dashboard.chatbot.train.')
                    ->group(function (Router $route) {
                        // train routes
                        $route->get('data', 'trainData')->name('data');
                        $route->post('delete-embedding', 'deleteEmbedding')->name('delete');
                        $route->post('generate-embedding', 'generateEmbedding')->name('generate.embedding');
                        $route->get('{chatbot}', 'train')->name('index');
                        $route->post('url', 'trainUrl')->name('url');
                        $route->post('file', 'trainFile')->name('file');
                        $route->post('text', 'trainText')->name('text');
                        $route->post('qa', 'trainQa')->name('qa');
                    });
                $route->post('dashboard/chatbot/avatar/upload', AvatarController::class)
                    ->name('dashboard.chatbot.upload.avatar');
            });

        return $this;
    }


    private function registerOptionalPlatformIntegrations(): void
    {
        $this->app->booted(function (): void {
            $sourceRegistry = 'App\\Extensions\\TitanAI\\System\\TitanAI\\Integration\\ConversationSourceRegistry';
            $policyRegistry = 'App\\Extensions\\TitanAI\\System\\TitanAI\\Integration\\ConversationSourcePolicyRegistry';
            $toolRegistry = 'App\\Extensions\\TitanAI\\System\\TitanAI\\Integration\\TrustedToolContributionRegistry';
            $sourceContract = 'App\\Extensions\\TitanAI\\System\\TitanAI\\Integration\\ConversationSourceAdapterContract';
            if (interface_exists($sourceContract) && class_exists($sourceRegistry) && class_exists($policyRegistry) && class_exists($toolRegistry)) {
                try {
                    $sources = $this->app->make($sourceRegistry);
                    if (! $sources->has('chatbot')) $sources->register($this->app->make(\App\Extensions\Chatbot\System\Integrations\TitanAI\TitanAIConversationSourceAdapter::class));
                    $policies = $this->app->make($policyRegistry);
                    if (! $policies->has('chatbot')) $policies->register('chatbot', $this->app->make(\App\Extensions\Chatbot\System\Integrations\TitanAI\ChatbotSourcePolicy::class));
                    $this->app->make($toolRegistry)->registerDynamicProvider('chatbot', $this->app->make(\App\Extensions\Chatbot\System\Integrations\TitanAI\ChatbotTrustedToolProvider::class));
                } catch (\Throwable $exception) { report($exception); }
            }

            $capabilityRegistry = 'App\\Extensions\\InteractionEngine\\System\\Registry\\CapabilityRegistry';
            $handlerContract = 'App\\Extensions\\InteractionEngine\\System\\Contracts\\CapabilityHandlerInterface';
            if (class_exists($capabilityRegistry) && interface_exists($handlerContract)) {
                try {
                    $registry = $this->app->make($capabilityRegistry);
                    $handler = $this->app->make(\App\Extensions\Chatbot\System\Capabilities\ChatbotCapabilityHandler::class);
                    foreach (\App\Extensions\Chatbot\System\Capabilities\ChatbotPlatformCapabilities::EXECUTABLE as $capability) {
                        if (in_array($capability, ['chatbot.identity.update','chatbot.knowledge.website.add','chatbot.knowledge.text.add','chatbot.knowledge.qa.add','chatbot.capabilities.update','chatbot.experience.update','chatbot.handoff.update','chatbot.preview','chatbot.activate'], true)) {
                            $registry->registerHandler($capability, $handler);
                        } else {
                            $registry->declare($capability);
                        }
                    }
                } catch (\Throwable $exception) { report($exception); }
            }

            Event::listen('titan-connect.chatbot.inbound', function ($companyId, $thread, $message): void {
                $this->app->make(\App\Extensions\Chatbot\System\Integrations\TitanConnect\TitanConnectInboundMessageListener::class)->handle((int)$companyId, $thread, $message);
            });
        });
    }

    private function router(): Router|Route
    {
        return $this->app['router'];
    }

    public function registerKey(): string
    {
        return 'chatbot';
    }
}
