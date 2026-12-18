<?php

declare(strict_types=1);

namespace App\Extensions\TitanAIWorkforce\System\Http\Controllers;

use App\Extensions\TitanAIWorkforce\System\Enums\DeadlockResolution;
use App\Extensions\TitanAIWorkforce\System\Enums\WorkforceMemberStatus;
use App\Extensions\TitanAIWorkforce\System\Enums\WorkforceTaskStatus;
use App\Extensions\TitanAIWorkforce\System\Enums\WorkforceTier;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceDivision;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceMember;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceTask;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceTaskHandoff;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceStaffingProposal;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceTeam;
use App\Extensions\TitanAIWorkforce\System\Services\ChainOfCommandService;
use App\Extensions\TitanAIWorkforce\System\Services\QueuePriorityService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceDelegationService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceGraphService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceBootstrapService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceTaskService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforcePlanningService;
use App\Extensions\TitanAIWorkforce\System\Services\ProactiveResponsibilityService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceQueueHealthService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceProactiveRuntimeService;
use App\Extensions\TitanAIWorkforce\System\Services\ManagerOperationsService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkloadSharingService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceCouncilService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceDisputeService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceTrustHealthService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceVerticalOverlayService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceControlRoomService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforcePerformanceService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceStaffingProposalService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceManifestLifecycleService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceMemberLifecycleService;
use App\Extensions\TitanAIWorkforce\System\Services\ManagerContinuityService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceDecisionRightsService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceDependencyService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceJourneySpineService;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceOutcomeHealthService;
use App\Extensions\TitanAIWorkforce\System\Support\CompanyContext;
use App\Extensions\TitanAIWorkforce\System\Host\TitanHostAuthorizationAdapter;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforcePermissions;
use App\Extensions\TitanAIWorkforce\System\Support\CoreWorkforceCatalog;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceManifestRegistry;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceRoleRegistry;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceResponsibilityRegistry;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use Illuminate\View\View;
use Carbon\CarbonImmutable;

class WorkforceController extends Controller
{
    public function __construct(
        private readonly WorkforceBootstrapService $bootstrap,
        private readonly WorkforceTaskService $tasks,
        private readonly ChainOfCommandService $chain,
        private readonly QueuePriorityService $priority,
        private readonly WorkforceDelegationService $delegation,
        private readonly WorkforceGraphService $graph,
        private readonly WorkforcePlanningService $planning,
        private readonly ProactiveResponsibilityService $responsibilities,
        private readonly WorkforceQueueHealthService $queueHealth,
        private readonly WorkforceProactiveRuntimeService $proactiveRuntime,
        private readonly ManagerOperationsService $managerOperations,
        private readonly WorkloadSharingService $workloadSharing,
        private readonly WorkforceCouncilService $councils,
        private readonly WorkforceDisputeService $disputes,
        private readonly WorkforceTrustHealthService $trustHealth,
        private readonly WorkforceVerticalOverlayService $verticalOverlay,
        private readonly WorkforceControlRoomService $controlRoomService,
        private readonly WorkforcePerformanceService $performance,
        private readonly WorkforceStaffingProposalService $staffingProposals,
        private readonly WorkforceManifestRegistry $manifestRegistry,
        private readonly WorkforceManifestLifecycleService $definitionLifecycle,
        private readonly WorkforceMemberLifecycleService $memberLifecycle,
        private readonly ManagerContinuityService $managerContinuity,
        private readonly WorkforceDecisionRightsService $decisionRights,
        private readonly WorkforceDependencyService $dependencies,
        private readonly WorkforceJourneySpineService $journeySpine,
        private readonly WorkforceOutcomeHealthService $outcomeHealth,
    ) {}

    public function index(): View
    {
        $companyId = $this->companyId();
        $this->bootstrap->ensureDivisions($companyId);
        $members = WorkforceMember::query()->forCompany($companyId)->where('is_active', true)->with(['division','manager'])->orderBy('tier')->orderBy('name')->get()->reject(fn ($m) => (bool) data_get($m->metadata ?? [], 'internal', false))->values();
        $open = WorkforceTask::query()->forCompany($companyId)->whereNotIn('status', ['COMPLETED','FAILED','CANCELLED','REJECTED'])->count();
        return view('titan-ai-workforce::dashboard.index', [
            'members' => $members,
            'openTasks' => $open,
            'reviewTasks' => WorkforceTask::query()->forCompany($companyId)->whereIn('status', ['UNDER_REVIEW','RECEIVER_REVIEW'])->count(),
            'blockedTasks' => WorkforceTask::query()->forCompany($companyId)->whereIn('status', ['BLOCKED','ESCALATED','AWAITING_DATA'])->count(),
            'workingMembers' => $members->where('status', WorkforceMemberStatus::Working)->count(),
        ]);
    }

    public function team(): View
    {
        $companyId = $this->companyId();
        $this->bootstrap->ensureDivisions($companyId);
        return view('titan-ai-workforce::team.index', [
            'divisions' => WorkforceDivision::query()->forCompany($companyId)->with(['members.manager','members.replacementFor'])->orderBy('name')->get(),
            'canManageStaff' => app(TitanHostAuthorizationAdapter::class)->allows(Auth::user(), WorkforcePermissions::STAFF_MANAGE, WorkforcePermissions::delegatedAdminPermissions()),
        ]);
    }

    public function create(): View
    {
        $companyId = $this->companyId();
        $divisions = $this->bootstrap->ensureDivisions($companyId);
        $roles = array_values(array_filter($this->manifestRegistry->roles(), static fn (array $role): bool => (int) ($role['tier'] ?? 0) < 3));
        $preselectedRole = (string) request()->query('role', '');
        $preselectedDefinition = $roles[0] ?? null;
        foreach ($roles as $role) {
            if (($role['role_id'] ?? null) === $preselectedRole || ($role['key'] ?? null) === $preselectedRole) { $preselectedDefinition = $role; break; }
        }
        $members = WorkforceMember::query()->forCompany($companyId)
            ->where('tier', WorkforceTier::Manager->value)->where('is_active', true)->orderBy('name')->get();
        return view('titan-ai-workforce::create.index', [
            'divisions' => collect($divisions),
            'managers' => $members,
            'roleCatalog' => $roles,
            'preselectedRole' => $preselectedRole,
            'preselectedOwner' => (string) ($preselectedDefinition['owner_extension'] ?? ''),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $companyId = $this->companyId();
        $data = $request->validate([
            'name' => ['required','string','max:120'],
            'key' => ['nullable','string','max:120'],
            'role_owner_extension' => ['required','string','max:180'],
            'role_definition_id' => ['required','string','max:180'],
            'manager_id' => ['nullable','integer'],
            'goals' => ['nullable','array'],
            'goals.*' => ['string','max:1000'],
            'local_instructions' => ['nullable','string','max:8000'],
            'schedule_config' => ['nullable','array'],
            'workload_config' => ['nullable','array'],
            'escalation_policy' => ['nullable','array'],
            'provider_preferences' => ['nullable','array'],
            'model_preferences' => ['nullable','array'],
            'assurance_required' => ['nullable','in:RED,AMBER,GREEN'],
        ]);

        try {
            $member = $this->memberLifecycle->activateFromDefinition(
                $companyId,
                (string) $data['role_owner_extension'],
                (string) $data['role_definition_id'],
                $data,
                Auth::id() ? (int) Auth::id() : null,
            );
            $this->responsibilities->syncMember($member);
        } catch (InvalidArgumentException $e) {
            throw ValidationException::withMessages(['role_definition_id' => $e->getMessage()]);
        }

        return redirect()->route('dashboard.user.titan-workforce.team')->with('success', __('Staff member activated from the installed extension RoleDefinition.'));
    }

    public function suspendStaff(Request $request, WorkforceMember $member): RedirectResponse
    {
        $data = $request->validate(['reason' => ['nullable','string','max:4000']]);
        $this->memberLifecycle->suspend($this->companyId(), $member, Auth::id() ? (int) Auth::id() : null, $data['reason'] ?? null);
        return back()->with('success', __('Staff member suspended. Historical work remains unchanged.'));
    }

    public function resumeStaff(WorkforceMember $member): RedirectResponse
    {
        try {
            $this->memberLifecycle->resume($this->companyId(), $member, Auth::id() ? (int) Auth::id() : null);
        } catch (InvalidArgumentException $e) {
            throw ValidationException::withMessages(['member' => $e->getMessage()]);
        }
        return back()->with('success', __('Staff member returned to active availability.'));
    }

    public function retireStaff(Request $request, WorkforceMember $member): RedirectResponse
    {
        $data = $request->validate([
            'reason' => ['nullable','string','max:4000'],
            'replacement_member_id' => ['nullable','integer'],
        ]);
        $replacement = null;
        if (! empty($data['replacement_member_id'])) {
            $replacement = WorkforceMember::query()->forCompany($this->companyId())->findOrFail((int) $data['replacement_member_id']);
        }
        try {
            $this->memberLifecycle->retire($this->companyId(), $member, $replacement, Auth::id() ? (int) Auth::id() : null, $data['reason'] ?? null);
        } catch (InvalidArgumentException $e) {
            throw ValidationException::withMessages(['member' => $e->getMessage()]);
        }
        return back()->with('success', __('Staff member retired. Historical ownership and task records were preserved.'));
    }

    public function tasks(Request $request): View
    {
        $companyId = $this->companyId();
        $query = WorkforceTask::query()->forCompany($companyId)->with(['assignee','manager','division'])->latest('last_activity_at');
        if ($request->filled('status')) { $query->where('status', $request->string('status')); }
        $rows = $query->paginate(30);
        $rows->getCollection()->transform(function (WorkforceTask $task) { $task->queue_score = $this->priority->score($task); return $task; });
        return view('titan-ai-workforce::tasks.index', ['tasks' => $rows, 'statuses' => WorkforceTaskStatus::cases()]);
    }

    public function calendar(): View
    {
        return view('titan-ai-workforce::calendar.index', ['members' => WorkforceMember::query()->forCompany($this->companyId())->where('is_active', true)->orderBy('name')->get()]);
    }

    public function analytics(): View
    {
        $companyId = $this->companyId();
        return view('titan-ai-workforce::analytics.index', [
            'stats' => [
                'completed' => WorkforceTask::query()->forCompany($companyId)->where('status','COMPLETED')->count(),
                'open' => WorkforceTask::query()->forCompany($companyId)->whereNotIn('status',['COMPLETED','FAILED','CANCELLED','REJECTED'])->count(),
                'review' => WorkforceTask::query()->forCompany($companyId)->whereIn('status',['UNDER_REVIEW','RECEIVER_REVIEW'])->count(),
                'exceptions' => WorkforceTask::query()->forCompany($companyId)->whereIn('status',['BLOCKED','FAILED','ESCALATED','REVISION_REQUIRED'])->count(),
            ],
            'members' => WorkforceMember::query()->forCompany($companyId)->where('is_active', true)->get()->reject(fn ($m) => (bool) data_get($m->metadata ?? [], 'internal', false))->values(),
            'performance' => $this->performance->forCompany($companyId),
        ]);
    }

    public function controlRoom(): View
    {
        $companyId = $this->companyId();
        $this->bootstrap->ensureDivisions($companyId);
        return view('titan-ai-workforce::control-room.index', [
            'controlRoom' => $this->controlRoomService->snapshot($companyId),
        ]);
    }

    public function refreshStaffingRecommendations(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'business_tier' => ['required','in:SOLO,SMALL,GROWING,ENTERPRISE'],
            'verticals' => ['nullable','array'],
            'verticals.*' => ['string','max:80'],
        ]);
        $rows = $this->staffingProposals->refreshFromCurrentQueues(
            $this->companyId(),
            (string) $data['business_tier'],
            $data['verticals'] ?? [],
        );
        return back()->with('success', __('Workforce Planning refreshed :count staffing recommendations. No staff were auto-activated.', ['count'=>$rows->count()]));
    }

    public function approveStaffingProposal(Request $request, WorkforceStaffingProposal $proposal): RedirectResponse
    {
        $data = $request->validate(['reason' => ['nullable','string','max:4000']]);
        $proposal = $this->staffingProposals->approve($this->companyId(), $proposal, (int) Auth::id(), $data['reason'] ?? null);
        return redirect()->route('dashboard.user.titan-workforce.create', ['role' => $proposal->role_key])
            ->with('success', __('Staffing recommendation approved. Employee Builder opened; activation still requires explicit creation.'));
    }

    public function rejectStaffingProposal(Request $request, WorkforceStaffingProposal $proposal): RedirectResponse
    {
        $data = $request->validate(['reason' => ['nullable','string','max:4000']]);
        $this->staffingProposals->reject($this->companyId(), $proposal, (int) Auth::id(), $data['reason'] ?? null);
        return back()->with('success', __('Staffing recommendation rejected.'));
    }

    public function apiControlRoom(): JsonResponse
    {
        return response()->json(['success' => true, 'control_room' => $this->controlRoomService->snapshot($this->companyId())]);
    }

    public function apiTasks(Request $request): JsonResponse
    {
        $companyId = $this->companyId();
        $query = WorkforceTask::query()->forCompany($companyId)->with(['assignee:id,name','manager:id,name'])->orderBy('scheduled_at');
        if ($request->filled('start_date')) { $query->where('scheduled_at','>=',$request->string('start_date')); }
        if ($request->filled('end_date')) { $query->where('scheduled_at','<=',$request->string('end_date')); }
        return response()->json(['success' => true, 'tasks' => $query->limit(1000)->get()]);
    }

    public function apiManifestHealth(): JsonResponse
    {
        $health = $this->manifestRegistry->health();
        return response()->json([
            'success' => true,
            'canonical_schema_version' => '2.0',
            'contributors' => $health,
            'healthy' => count(array_filter($health, static fn (array $row): bool => in_array($row['status'] ?? null, ['HEALTHY','LEGACY_NORMALIZED'], true))),
            'quarantined' => count(array_filter($health, static fn (array $row): bool => ($row['status'] ?? null) === 'QUARANTINED')),
        ]);
    }

    public function apiRoles(Request $request): JsonResponse
    {
        $vertical = trim((string) $request->query('vertical', ''));
        $roles = $vertical !== '' ? WorkforceRoleRegistry::forVertical($vertical) : WorkforceRoleRegistry::all();
        return response()->json(['success' => true, 'count' => count($roles), 'roles' => $roles]);
    }

    public function apiWorkforcePlan(Request $request): JsonResponse
    {
        $data = $request->validate([
            'business_tier' => ['nullable','in:SOLO,SMALL,GROWING,ENTERPRISE'],
            'verticals' => ['nullable','array'],
            'verticals.*' => ['string','max:80'],
            'metrics' => ['nullable','array'],
        ]);
        $recommendations = $this->planning->recommend(
            $this->companyId(),
            (string) ($data['business_tier'] ?? 'SMALL'),
            $data['verticals'] ?? [],
            $data['metrics'] ?? [],
        );
        return response()->json(['success' => true, 'auto_hire' => false, 'recommendations' => $recommendations]);
    }

    public function submitTask(WorkforceTask $task): RedirectResponse
    {
        $this->authorizeTask($task); $maker = $this->memberFromRequest((int) $task->assignee_member_id);
        $this->chain->submit($task, $maker); return back()->with('success', __('Task submitted to Manager review.'));
    }

    public function reviewTask(Request $request, WorkforceTask $task): RedirectResponse
    {
        $this->authorizeTask($task); $data = $request->validate(['manager_id'=>['required','integer'],'decision'=>['required','in:approve,revise'],'reason'=>['nullable','string','max:4000']]);
        $manager = $this->memberFromRequest((int) $data['manager_id']);
        $this->chain->managerDecision($task, $manager, $data['decision']==='approve', $data['reason'] ?? null); return back()->with('success', __('Manager decision recorded.'));
    }

    public function handoffTask(Request $request, WorkforceTask $task): RedirectResponse
    {
        $this->authorizeTask($task); $data = $request->validate(['origin_manager_id'=>['required','integer'],'receiving_manager_id'=>['required','integer'],'receiving_specialist_id'=>['nullable','integer'],'reason'=>['nullable','string','max:4000']]);
        $origin = $this->memberFromRequest((int) $data['origin_manager_id']); $receiver = $this->memberFromRequest((int) $data['receiving_manager_id']);
        $specialist = !empty($data['receiving_specialist_id']) ? $this->memberFromRequest((int) $data['receiving_specialist_id']) : null;
        $this->chain->handoff($task, $origin, $receiver, $specialist, $data['reason'] ?? null); return back()->with('success', __('Governed handoff sent to receiving Manager.'));
    }


    public function delegateAction(Request $request, WorkforceTask $task): RedirectResponse
    {
        $this->authorizeTask($task);
        $data = $request->validate(['manager_id'=>['required','integer'],'action_worker_id'=>['nullable','integer']]);
        $manager = $this->memberFromRequest((int) $data['manager_id']);
        $child = $this->delegation->toActionWorker($task, $manager, !empty($data['action_worker_id']) ? (int) $data['action_worker_id'] : null);
        return back()->with('success', __('Approved work delegated to Action Worker :id.', ['id'=>$child->task_uuid]));
    }

    public function receiverReview(Request $request, WorkforceTaskHandoff $handoff): RedirectResponse
    {
        if ((int) $handoff->company_id !== $this->companyId()) { abort(404); }
        $data = $request->validate(['receiver_id'=>['required','integer'],'decision'=>['required','in:accept,return'],'reason'=>['nullable','string','max:4000']]);
        $receiver = $this->memberFromRequest((int) $data['receiver_id']);
        $this->chain->receiverDecision($handoff, $receiver, $data['decision']==='accept', $data['reason'] ?? null); return back()->with('success', __('Receiving Manager decision recorded.'));
    }

    public function resolveDeadlock(Request $request, WorkforceTask $task): RedirectResponse
    {
        $this->authorizeTask($task); $data = $request->validate(['actor_id'=>['required','integer'],'resolution'=>['required','string'],'reason'=>['nullable','string','max:4000']]);
        $actor = $this->memberFromRequest((int) $data['actor_id']);
        $this->chain->resolveDeadlock($task, $actor, DeadlockResolution::from($data['resolution']), $data['reason'] ?? null); return back()->with('success', __('Deadlock resolution recorded.'));
    }


    public function decomposeTask(Request $request, WorkforceTask $task): RedirectResponse
    {
        $this->authorizeTask($task);
        $data = $request->validate([
            'manager_id' => ['required','integer'],
            'plan' => ['required','array'],
            'plan.steps' => ['required','array','min:1','max:50'],
        ]);
        $manager = $this->memberFromRequest((int) $data['manager_id']);
        $children = $this->managerOperations->decompose($task, $manager, ['workforce_plan' => $data['plan']]);
        return back()->with('success', __('Manager objective decomposed into :count governed tasks.', ['count'=>count($children)]));
    }

    public function reassignTask(Request $request, WorkforceTask $task): RedirectResponse
    {
        $this->authorizeTask($task);
        $data = $request->validate([
            'manager_id' => ['required','integer'],
            'target_member_id' => ['required','integer'],
            'reason' => ['required','string','max:4000'],
        ]);
        $manager = $this->memberFromRequest((int) $data['manager_id']);
        $target = $this->memberFromRequest((int) $data['target_member_id']);
        $this->workloadSharing->reassign($task, $manager, $target, (string) $data['reason']);
        return back()->with('success', __('Task reassigned without transferring authority.'));
    }

    public function apiManagerQueue(Request $request): JsonResponse
    {
        $data = $request->validate(['manager_id'=>['required','integer']]);
        $manager = $this->memberFromRequest((int) $data['manager_id']);
        $rows = WorkforceTask::query()->forCompany($this->companyId())
            ->where('manager_member_id', $manager->id)
            ->whereNotIn('status', ['COMPLETED','FAILED','CANCELLED','REJECTED'])
            ->with(['assignee:id,name','division:id,key,name'])
            ->get()
            ->map(function (WorkforceTask $task) {
                $task->queue_score = $this->priority->score($task);
                return $task;
            })
            ->sortByDesc('queue_score')->values();
        return response()->json(['success'=>true,'manager_id'=>$manager->id,'count'=>$rows->count(),'tasks'=>$rows]);
    }

    public function apiConveneCouncil(Request $request): JsonResponse
    {
        $data = $request->validate([
            'council_key' => ['required','in:daily_ops,weekly_performance'],
            'context' => ['nullable','array'],
        ]);
        $task = $this->councils->convene($this->companyId(), (string) $data['council_key'], $data['context'] ?? []);
        return response()->json(['success'=>true,'task_id'=>$task->task_uuid,'status'=>$task->status->value]);
    }

    public function apiRaiseDispute(Request $request): JsonResponse
    {
        $data = $request->validate([
            'conflict' => ['required','string','max:120'],
            'context' => ['required','array'],
            'context.participant_manager_ids' => ['required','array','min:2','max:20'],
            'context.participant_manager_ids.*' => ['integer'],
        ]);
        foreach ($data['context']['participant_manager_ids'] as $managerId) $this->memberFromRequest((int) $managerId);
        $task = $this->disputes->raise($this->companyId(), (string) $data['conflict'], $data['context']);
        return response()->json(['success'=>true,'task_id'=>$task->task_uuid,'status'=>$task->status->value]);
    }

    public function apiProactiveResponsibilities(Request $request): JsonResponse
    {
        $data = $request->validate(['role' => ['required','string','max:180']]);
        $definition = WorkforceRoleRegistry::find((string) $data['role']);
        if (! $definition) { abort(404); }
        return response()->json([
            'success' => true,
            'role' => $definition['role_id'],
            'routines' => WorkforceResponsibilityRegistry::forRole((string) $definition['key'], $definition['activation']['verticals'] ?? []),
        ]);
    }

    public function apiQueueHealth(Request $request): JsonResponse
    {
        $data = $request->validate(['manager_id' => ['required','integer']]);
        $manager = $this->memberFromRequest((int) $data['manager_id']);
        return response()->json(['success' => true, 'manager_id' => $manager->id, 'queue_health' => $this->queueHealth->forManager($manager)]);
    }

    public function apiProactiveRuntime(): JsonResponse
    {
        return response()->json(['success' => true, 'proactive_runtime' => $this->proactiveRuntime->snapshot($this->companyId())]);
    }

    public function apiTrustHealth(): JsonResponse
    {
        return response()->json(['success' => true, 'trust_health' => $this->trustHealth->forCompany($this->companyId())]);
    }

    public function apiJourney(WorkforceTask $task): JsonResponse
    {
        $this->authorizeTask($task);
        return response()->json([
            'success' => true,
            'company_id' => $this->companyId(),
            'task_id' => $task->task_uuid,
            'trace_id' => $task->trace_id,
            'correlation_id' => $task->correlation_id,
            'journey' => $this->journeySpine->journeyForTask($task),
        ]);
    }

    public function apiOutcomeHealth(Request $request): JsonResponse
    {
        return response()->json([
            'success' => true,
            'outcome_health' => $this->outcomeHealth->snapshot(
                $this->companyId(),
                max(5, (int) $request->integer('late_after_minutes', 30)),
            ),
        ]);
    }

    public function apiVerticalOverlay(Request $request): JsonResponse
    {
        $data = $request->validate([
            'verticals' => ['nullable','array'],
            'verticals.*' => ['string','max:80'],
            'jurisdiction' => ['nullable','string','max:120'],
            'business_tier' => ['nullable','in:SOLO,SMALL,GROWING,ENTERPRISE'],
        ]);
        return response()->json([
            'success' => true,
            'vertical_overlay' => $this->verticalOverlay->resolve($this->companyId(), $data),
        ]);
    }



    public function apiChainIntegrity(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'chain_integrity' => $this->dependencies->integritySnapshot($this->companyId()),
        ]);
    }

    public function apiOrganisationGraph(): JsonResponse
    {
        return response()->json(['success' => true, 'graph' => $this->graph->snapshot($this->companyId())]);
    }

    public function apiDecisionRights(Request $request): JsonResponse
    {
        $data = $request->validate([
            'decision' => ['nullable','string','max:180'],
            'owner_extension' => ['nullable','string','max:180'],
        ]);
        if (! empty($data['decision'])) {
            return response()->json([
                'success' => true,
                'decision_right' => $this->decisionRights->decision((string) $data['decision'], $data['owner_extension'] ?? null),
                'authority_note' => 'RACI does not confer execution authority.',
            ]);
        }
        return response()->json([
            'success' => true,
            'decision_rights' => $this->manifestRegistry->decisionRights(),
            'authority_note' => 'RACI does not confer execution authority.',
        ]);
    }

    public function setStaffManager(Request $request, WorkforceMember $member): RedirectResponse
    {
        $data = $request->validate(['manager_id' => ['required','integer']]);
        $manager = $this->memberFromRequest((int) $data['manager_id']);
        $this->graph->setManager($member, $manager);
        return back()->with('success', __('Reporting Manager updated after graph-cycle validation.'));
    }

    public function appointDeputy(Request $request, WorkforceMember $member): RedirectResponse
    {
        $data = $request->validate([
            'deputy_id' => ['required','integer'],
            'scope' => ['required','array','min:1','max:50'],
            'scope.*' => ['string','max:180'],
            'expires_at' => ['required','date','after:now'],
        ]);
        $deputy = $this->memberFromRequest((int) $data['deputy_id']);
        $this->managerContinuity->appointDeputy($member, $deputy, CarbonImmutable::parse((string) $data['expires_at']), $data['scope']);
        return back()->with('success', __('Scoped deputy coverage appointed.'));
    }

    public function legacyRedirect(): RedirectResponse { return redirect()->route('dashboard.user.titan-workforce.index'); }

    private function companyId(): int { return CompanyContext::id(Auth::user()); }
    private function memberFromRequest(int $id): WorkforceMember { return WorkforceMember::query()->forCompany($this->companyId())->findOrFail($id); }
    private function authorizeTask(WorkforceTask $task): void { if ((int) $task->company_id !== $this->companyId()) { abort(404); } }
}
