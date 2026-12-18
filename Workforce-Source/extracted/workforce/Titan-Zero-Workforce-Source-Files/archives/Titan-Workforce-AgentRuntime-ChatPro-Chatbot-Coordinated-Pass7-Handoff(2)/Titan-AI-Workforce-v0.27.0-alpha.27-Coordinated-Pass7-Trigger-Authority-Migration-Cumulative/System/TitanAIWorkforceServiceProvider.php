<?php

declare(strict_types=1);

namespace App\Extensions\TitanAIWorkforce\System;

use App\Domains\Marketplace\Contracts\ExtensionRegisterKeyProviderInterface;
use App\Domains\Marketplace\Contracts\UninstallExtensionServiceProviderInterface;
use App\Extensions\TitanAIWorkforce\System\Contracts\AgentRuntimeContract;
use App\Extensions\TitanAIWorkforce\System\Adapters\LegacyTitanAIRuntimeAdapter;
use App\Extensions\TitanAIWorkforce\System\Services\FailClosedAgentRuntime;
use App\Extensions\TitanAIWorkforce\System\Services\AgentRuntimeGateway;
use App\Extensions\TitanAIWorkforce\System\Services\RuntimeProfileBindingService;
use App\Extensions\TitanAIWorkforce\System\Services\AgentWorkflowProposalIngressService;
use App\Extensions\TitanAIWorkforce\System\Services\AgentTriggerSignalIngressService;
use App\Extensions\TitanAIWorkforce\System\Services\LegacyAgentWorkflowRuntimeBridge;
use App\Extensions\TitanAIWorkforce\System\Services\LegacyAgentTriggerScanBridge;
use App\Extensions\TitanAIWorkforce\System\Console\Commands\DispatchDueWorkforceSchedulesCommand;
use App\Extensions\TitanAIWorkforce\System\Console\Commands\RunWorkforceProactiveManagementCommand;
use App\Extensions\TitanAIWorkforce\System\Console\Commands\SyncWorkforceResponsibilitiesCommand;
use App\Extensions\TitanAIWorkforce\System\Console\Commands\RetryWorkforceSignalOutboxCommand;
use App\Extensions\TitanAIWorkforce\System\Console\Commands\ReconcileWorkforceDefinitionsCommand;
use App\Extensions\TitanAIWorkforce\System\Console\Commands\SyncWorkforceMenuCommand;
use App\Extensions\TitanAIWorkforce\System\Http\Controllers\WorkforceController;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforcePermissions;
use App\Extensions\TitanAIWorkforce\System\Http\Middleware\AuthorizeWorkforceRequest;
use App\Extensions\TitanAIWorkforce\System\Host\TitanHostAuthorizationAdapter;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceMember;
use App\Extensions\TitanAIWorkforce\System\Navigation\HostNavigationRegistrar;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceTask;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceTaskHandoff;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceStaffingProposal;
use App\Extensions\TitanAIWorkforce\System\Policies\WorkforceMemberPolicy;
use App\Extensions\TitanAIWorkforce\System\Support\CompanyContext;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceEventTriggerService;
use App\Extensions\TitanAIWorkforce\System\Services\ProactiveManagerService;
use App\Extensions\TitanAIWorkforce\System\Services\ProactiveResponsibilityService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceQueueHealthService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceProactiveRuntimeService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceObjectiveIngressService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforcePlanningService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkloadSharingService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceDecisionRightsService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceDependencyService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceGraphService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceEscalationService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceMaturityService;
use App\Extensions\TitanAIWorkforce\System\Services\ManagerContinuityService;
use App\Extensions\TitanAIWorkforce\System\Services\ManagerOperationsService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceCouncilService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceDisputeService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceOutcomeFeedbackService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceJourneySpineService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceOutcomeHealthService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceExecutionService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceExecutionRecoveryService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforcePostActionVerificationService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceAutonomyService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforcePreExecutionGovernanceService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceTrustHealthService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceVerticalOverlayService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceControlRoomService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforcePerformanceService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceStaffingProposalService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceManifestLifecycleService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceMemberLifecycleService;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceCapabilityCatalog;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceRoleRegistry;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceManifestRegistry;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceResponsibilityRegistry;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceOrganisationPolicyRegistry;
use App\Extensions\TitanAIWorkforce\System\TitanAI\WorkforceConversationSourceAdapter;
use App\Extensions\TitanAIWorkforce\System\TitanAI\WorkforceSourcePolicy;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Routing\Router;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\ServiceProvider;

class TitanAIWorkforceServiceProvider extends ServiceProvider implements ExtensionRegisterKeyProviderInterface, UninstallExtensionServiceProviderInterface
{
    public function register(): void
    {
        // Central Workforce owns discovery/orchestration only. Domain extensions own their manifests.
        $this->app->singleton(WorkforceManifestRegistry::class, fn ($app) => new WorkforceManifestRegistry($app));
        $this->app->singleton(TitanHostAuthorizationAdapter::class);
        $this->app->alias(WorkforceManifestRegistry::class, 'titan.workforce.manifests');
        $this->app->alias(WorkforceManifestRegistry::class, 'titan-workforce.manifests');
        $this->app->alias(WorkforceManifestRegistry::class, 'titan.workforce.manifest-registry');
        $this->app->alias(WorkforceManifestRegistry::class, 'titan.workforce.role-registry');

        // Versioned AI staff runtime port. Pass 4 late-binds the extracted Titan Agent Runtime
        // transport when installed, retains the legacy Titan AI adapter as compatibility fallback,
        // and otherwise fails closed. Workforce never imports Agent implementation classes.
        $this->app->singleton(FailClosedAgentRuntime::class);
        $this->app->singleton(AgentRuntimeContract::class, AgentRuntimeGateway::class);
        $this->app->alias(AgentRuntimeContract::class, AgentRuntimeContract::PROTOCOL);
        $this->app->singleton(RuntimeProfileBindingService::class);
        $this->app->alias(RuntimeProfileBindingService::class, 'titan.workforce.runtime-profiles');
        $this->app->singleton('titan.ai-workforce.workflow-proposal/1', fn ($app) => $app->make(AgentWorkflowProposalIngressService::class));
        $this->app->singleton('titan.ai-workforce.agent-trigger/1', fn ($app) => $app->make(AgentTriggerSignalIngressService::class));
        $this->app->singleton(LegacyAgentWorkflowRuntimeBridge::class);
        $this->app->singleton(LegacyAgentTriggerScanBridge::class);
    }

    public function boot(Kernel $kernel): void
    {
        $this->loadViewsFrom(__DIR__ . '/../resources/views/workforce', $this->registerKey());
        $this->loadMigrationsFrom(__DIR__ . '/../database/migrations');
        Gate::policy(WorkforceMember::class, WorkforceMemberPolicy::class);
        $this->app['router']->aliasMiddleware('titan.workforce.authorize', AuthorizeWorkforceRequest::class);
        $this->registerRoutes();
        $this->registerCommands();
        $this->registerEngineAdapters();
        $this->app->booted(function () {
            // Discover extension-owned workforce manifests after all extension service providers have registered.
            $this->app->make(WorkforceManifestRegistry::class)->all();
            $navigation = $this->app->make(HostNavigationRegistrar::class);
            $navigation->registerContributions();
            $navigation->syncHostMenu();
        });
    }


    private function registerEngineAdapters(): void
    {
        // Titan AI Core may submit organisational objectives through this stable ingress contract.
        $this->app->singleton('titan.workforce.objectives', fn ($app) => $app->make(WorkforceObjectiveIngressService::class));
        $this->app->singleton('titan.workforce.capabilities', fn () => WorkforceCapabilityCatalog::all());
        $this->app->singleton('titan.workforce.roles', fn ($app) => $app->make(WorkforceManifestRegistry::class)->roles());
        $this->app->singleton('titan.workforce.manifest-health', fn ($app) => $app->make(WorkforceManifestRegistry::class)->health());
        $this->app->singleton('titan.workforce.manifest-lifecycle', fn ($app) => $app->make(WorkforceManifestLifecycleService::class));
        $this->app->singleton('titan.workforce.member-lifecycle', fn ($app) => $app->make(WorkforceMemberLifecycleService::class));
        $this->app->singleton('titan.workforce.organisation-policy', fn () => WorkforceOrganisationPolicyRegistry::all());
        $this->app->singleton('titan.workforce.planning', fn ($app) => $app->make(WorkforcePlanningService::class));
        $this->app->singleton('titan.workforce.responsibilities', fn () => WorkforceResponsibilityRegistry::all());
        $this->app->singleton('titan.workforce.queue-health', fn ($app) => $app->make(WorkforceQueueHealthService::class));
        $this->app->singleton('titan.workforce.proactive-runtime', fn ($app) => $app->make(WorkforceProactiveRuntimeService::class));
        $this->app->singleton('titan.workforce.proactive-management', fn ($app) => $app->make(ProactiveManagerService::class));
        $this->app->singleton('titan.workforce.proactive-responsibility-sync', fn ($app) => $app->make(ProactiveResponsibilityService::class));
        $this->app->singleton('titan.workforce.workload-sharing', fn ($app) => $app->make(WorkloadSharingService::class));
        $this->app->singleton('titan.workforce.organisation-graph', fn ($app) => $app->make(WorkforceGraphService::class));
        $this->app->singleton('titan.workforce.decision-rights', fn ($app) => $app->make(WorkforceDecisionRightsService::class));
        $this->app->singleton('titan.workforce.chain-integrity', fn ($app) => $app->make(WorkforceDependencyService::class));
        $this->app->singleton('titan.workforce.escalation', fn ($app) => $app->make(WorkforceEscalationService::class));
        $this->app->singleton('titan.workforce.maturity', fn ($app) => $app->make(WorkforceMaturityService::class));
        $this->app->singleton('titan.workforce.manager-continuity', fn ($app) => $app->make(ManagerContinuityService::class));
        $this->app->singleton('titan.workforce.manager-operations', fn ($app) => $app->make(ManagerOperationsService::class));
        $this->app->singleton('titan.workforce.councils', fn ($app) => $app->make(WorkforceCouncilService::class));
        $this->app->singleton('titan.workforce.disputes', fn ($app) => $app->make(WorkforceDisputeService::class));
        $this->app->singleton('titan.workforce.outcomes', fn ($app) => $app->make(WorkforceOutcomeFeedbackService::class));
        $this->app->singleton('titan.workforce.journey-spine', fn ($app) => $app->make(WorkforceJourneySpineService::class));
        $this->app->singleton('titan.workforce.outcome-health', fn ($app) => $app->make(WorkforceOutcomeHealthService::class));
        $this->app->singleton('titan.workforce.autonomy', fn ($app) => $app->make(WorkforceAutonomyService::class));
        $this->app->singleton('titan.workforce.pre-execution-governance', fn ($app) => $app->make(WorkforcePreExecutionGovernanceService::class));
        $this->app->singleton('titan.workforce.execution', fn ($app) => $app->make(WorkforceExecutionService::class));
        $this->app->singleton('titan.workforce.execution-recovery', fn ($app) => $app->make(WorkforceExecutionRecoveryService::class));
        $this->app->singleton('titan.workforce.execution-verification', fn ($app) => $app->make(WorkforcePostActionVerificationService::class));
        $this->app->singleton('titan.workforce.trust-health', fn ($app) => $app->make(WorkforceTrustHealthService::class));
        $this->app->singleton('titan.workforce.vertical-overlay', fn ($app) => $app->make(WorkforceVerticalOverlayService::class));
        $this->app->singleton('titan.workforce.control-room', fn ($app) => $app->make(WorkforceControlRoomService::class));
        $this->app->singleton('titan.workforce.performance', fn ($app) => $app->make(WorkforcePerformanceService::class));
        $this->app->singleton('titan.workforce.staffing-proposals', fn ($app) => $app->make(WorkforceStaffingProposalService::class));
        $this->app->singleton('titan.workforce.authorization', fn ($app) => $app->make(TitanHostAuthorizationAdapter::class));
        $this->app->singleton('titan.workforce.permissions', fn () => WorkforcePermissions::all());

        if (class_exists(\App\Extensions\TitanAI\System\TitanAI\Integration\ConversationSourceRegistry::class)) {
            $sources = $this->app->make(\App\Extensions\TitanAI\System\TitanAI\Integration\ConversationSourceRegistry::class);
            if (! $sources->has('titan-workforce')) {
                $sources->register($this->app->make(WorkforceConversationSourceAdapter::class));
            }
            $policies = $this->app->make(\App\Extensions\TitanAI\System\TitanAI\Integration\ConversationSourcePolicyRegistry::class);
            if (! $policies->has('titan-workforce')) {
                $policies->register('titan-workforce', $this->app->make(WorkforceSourcePolicy::class));
            }
        }

        // Host/extension-manager integration points. Payloads are intentionally tolerant, but
        // reconciliation identity is always exact extension key + role_id.
        Event::listen('titan.extension.activated', fn ($event = null) => app(WorkforceManifestLifecycleService::class)->onActivated($event));
        Event::listen('titan.extension.upgraded', fn ($event = null) => app(WorkforceManifestLifecycleService::class)->onUpgraded($event));
        Event::listen('titan.extension.disabled', fn ($event = null) => app(WorkforceManifestLifecycleService::class)->onDisabled($event));
        Event::listen('titan.extension.uninstalled', fn ($event = null) => app(WorkforceManifestLifecycleService::class)->onUninstalled($event));

        // Titan Signal may publish a canonical envelope on this event. Event-triggered responsibilities
        // create persistent governed tasks with signal-derived idempotency keys.
        Event::listen('titan.signal', function (array $envelope = []) {
            $eventType = (string) ($envelope['event_type'] ?? data_get($envelope, 'payload.event_type', ''));
            if ($eventType === AgentTriggerSignalIngressService::EVENT_TYPE) {
                app(AgentTriggerSignalIngressService::class)->receive($envelope);
            } elseif ($eventType !== '') {
                app(WorkforceEventTriggerService::class)->handle($eventType, $envelope);
            }
            $payload = is_array($envelope['payload'] ?? null) ? $envelope['payload'] : [];
            $outcomeVerified = ($payload['outcome_verified'] ?? false) === true;
            if ($outcomeVerified && ! str_starts_with($eventType, 'workforce.')) {
                app(WorkforceOutcomeFeedbackService::class)->observeExternalVerifiedOutcome($envelope);
            }
        });
    }

    private function registerCommands(): void
    {
        if (! $this->app->runningInConsole()) { return; }
        $this->commands([DispatchDueWorkforceSchedulesCommand::class, RetryWorkforceSignalOutboxCommand::class, SyncWorkforceResponsibilitiesCommand::class, RunWorkforceProactiveManagementCommand::class, ReconcileWorkforceDefinitionsCommand::class, SyncWorkforceMenuCommand::class]);
        $this->app->booted(function () {
            $schedule = $this->app->make(Schedule::class);
            $schedule->command('titan-workforce:dispatch-due')->everyMinute()->withoutOverlapping(5);
            $schedule->command('titan-workforce:proactive-management')->everyFiveMinutes()->withoutOverlapping(5);
            $schedule->command('titan-workforce:retry-signals')->everyFiveMinutes()->withoutOverlapping(5);
            $schedule->command('titan-workforce:sync-responsibilities')->hourlyAt(7)->withoutOverlapping(10);
        });
    }

    private function registerRoutes(): void
    {
        Route::bind('member', function ($value) {
            if (! Auth::check()) { abort(404); }
            return WorkforceMember::query()->forCompany(CompanyContext::id(Auth::user()))->findOrFail($value);
        });
        Route::bind('task', function ($value) {
            if (! Auth::check()) { abort(404); }
            return WorkforceTask::query()->forCompany(CompanyContext::id(Auth::user()))->findOrFail($value);
        });
        Route::bind('handoff', function ($value) {
            if (! Auth::check()) { abort(404); }
            return WorkforceTaskHandoff::query()->forCompany(CompanyContext::id(Auth::user()))->findOrFail($value);
        });
        Route::bind('proposal', function ($value) {
            if (! Auth::check()) { abort(404); }
            return WorkforceStaffingProposal::query()->forCompany(CompanyContext::id(Auth::user()))->findOrFail($value);
        });

        $this->app['router']->group(['middleware'=>['web','auth'], 'prefix'=>'dashboard/user/titan-workforce', 'as'=>'dashboard.user.titan-workforce.'], function (Router $router) {
            $read = 'titan.workforce.authorize:titan-workforce.read';
            $staffAdd = 'titan.workforce.authorize:titan-workforce.staff.add';
            $staffManage = 'titan.workforce.authorize:titan-workforce.staff.manage';
            $organisationManage = 'titan.workforce.authorize:titan-workforce.organisation.manage';
            $review = 'titan.workforce.authorize:titan-workforce.tasks.review';
            $reassign = 'titan.workforce.authorize:titan-workforce.tasks.reassign';
            $staffing = 'titan.workforce.authorize:titan-workforce.staffing.approve';
            $deadlock = 'titan.workforce.authorize:titan-workforce.deadlocks.resolve';
            $controlRoom = 'titan.workforce.authorize:titan-workforce.control-room';

            $router->get('', [WorkforceController::class,'index'])->middleware($read)->name('index');
            $router->get('team', [WorkforceController::class,'team'])->middleware($read)->name('team');
            $router->get('staff/create', [WorkforceController::class,'create'])->middleware($staffAdd)->name('create');
            $router->post('staff', [WorkforceController::class,'store'])->middleware($staffAdd)->name('store');
            $router->post('staff/{member}/suspend', [WorkforceController::class,'suspendStaff'])->middleware($staffManage)->name('staff.suspend');
            $router->post('staff/{member}/resume', [WorkforceController::class,'resumeStaff'])->middleware($staffManage)->name('staff.resume');
            $router->post('staff/{member}/retire', [WorkforceController::class,'retireStaff'])->middleware($staffManage)->name('staff.retire');
            $router->post('staff/{member}/manager', [WorkforceController::class,'setStaffManager'])->middleware($organisationManage)->name('staff.manager');
            $router->post('staff/{member}/deputy', [WorkforceController::class,'appointDeputy'])->middleware($organisationManage)->name('staff.deputy');
            $router->get('tasks', [WorkforceController::class,'tasks'])->middleware($read)->name('tasks');
            $router->get('calendar', [WorkforceController::class,'calendar'])->middleware($read)->name('calendar');
            $router->get('analytics', [WorkforceController::class,'analytics'])->middleware($read)->name('analytics');
            $router->get('control-room', [WorkforceController::class,'controlRoom'])->middleware($controlRoom)->name('control-room');
            $router->post('staffing/refresh', [WorkforceController::class,'refreshStaffingRecommendations'])->middleware($staffing)->name('staffing.refresh');
            $router->post('staffing/{proposal}/approve', [WorkforceController::class,'approveStaffingProposal'])->middleware($staffing)->name('staffing.approve');
            $router->post('staffing/{proposal}/reject', [WorkforceController::class,'rejectStaffingProposal'])->middleware($staffing)->name('staffing.reject');
            $router->get('api/tasks', [WorkforceController::class,'apiTasks'])->middleware($read)->name('api.tasks');
            $router->get('api/roles', [WorkforceController::class,'apiRoles'])->middleware($read)->name('api.roles');
            $router->get('api/manifest-health', [WorkforceController::class,'apiManifestHealth'])->middleware($read)->name('api.manifest-health');
            $router->get('api/workforce-plan', [WorkforceController::class,'apiWorkforcePlan'])->middleware($read)->name('api.workforce-plan');
            $router->get('api/manager-queue', [WorkforceController::class,'apiManagerQueue'])->middleware($read)->name('api.manager-queue');
            $router->get('api/organisation-graph', [WorkforceController::class,'apiOrganisationGraph'])->middleware($read)->name('api.organisation-graph');
            $router->get('api/decision-rights', [WorkforceController::class,'apiDecisionRights'])->middleware($read)->name('api.decision-rights');
            $router->get('api/chain-integrity', [WorkforceController::class,'apiChainIntegrity'])->middleware($read)->name('api.chain-integrity');
            $router->get('api/proactive-responsibilities', [WorkforceController::class,'apiProactiveResponsibilities'])->middleware($read)->name('api.proactive-responsibilities');
            $router->get('api/queue-health', [WorkforceController::class,'apiQueueHealth'])->middleware($read)->name('api.queue-health');
            $router->get('api/proactive-runtime', [WorkforceController::class,'apiProactiveRuntime'])->middleware($read)->name('api.proactive-runtime');
            $router->get('api/trust-health', [WorkforceController::class,'apiTrustHealth'])->middleware($read)->name('api.trust-health');
            $router->get('api/journey/{task}', [WorkforceController::class,'apiJourney'])->middleware($read)->name('api.journey');
            $router->get('api/outcome-health', [WorkforceController::class,'apiOutcomeHealth'])->middleware($read)->name('api.outcome-health');
            $router->get('api/control-room', [WorkforceController::class,'apiControlRoom'])->middleware($controlRoom)->name('api.control-room');
            $router->get('api/vertical-overlay', [WorkforceController::class,'apiVerticalOverlay'])->middleware($read)->name('api.vertical-overlay');
            $router->post('api/councils/convene', [WorkforceController::class,'apiConveneCouncil'])->middleware($review)->name('api.councils.convene');
            $router->post('api/disputes', [WorkforceController::class,'apiRaiseDispute'])->middleware($review)->name('api.disputes');
            $router->post('tasks/{task}/submit', [WorkforceController::class,'submitTask'])->middleware($review)->name('tasks.submit');
            $router->post('tasks/{task}/decompose', [WorkforceController::class,'decomposeTask'])->middleware($review)->name('tasks.decompose');
            $router->post('tasks/{task}/reassign', [WorkforceController::class,'reassignTask'])->middleware($reassign)->name('tasks.reassign');
            $router->post('tasks/{task}/review', [WorkforceController::class,'reviewTask'])->middleware($review)->name('tasks.review');
            $router->post('tasks/{task}/handoff', [WorkforceController::class,'handoffTask'])->middleware($review)->name('tasks.handoff');
            $router->post('tasks/{task}/delegate-action', [WorkforceController::class,'delegateAction'])->middleware($review)->name('tasks.delegate-action');
            $router->post('handoffs/{handoff}/review', [WorkforceController::class,'receiverReview'])->middleware($review)->name('handoffs.review');
            $router->post('tasks/{task}/deadlock', [WorkforceController::class,'resolveDeadlock'])->middleware($deadlock)->name('tasks.deadlock');
        });

        // Compatibility route: old BlogPilot bookmarks do not 404 after upgrade.
        $this->app['router']->group(['middleware'=>['web','auth','titan.workforce.authorize:titan-workforce.read'], 'prefix'=>'dashboard/user/blogpilot/agent'], function (Router $router) {
            $router->get('{any?}', [WorkforceController::class,'legacyRedirect'])->where('any','.*')->name('dashboard.user.blogpilot.agent.compat');
        });
    }

    public static function uninstall(): void {}
    public function registerKey(): string { return 'titan-ai-workforce'; }
}
