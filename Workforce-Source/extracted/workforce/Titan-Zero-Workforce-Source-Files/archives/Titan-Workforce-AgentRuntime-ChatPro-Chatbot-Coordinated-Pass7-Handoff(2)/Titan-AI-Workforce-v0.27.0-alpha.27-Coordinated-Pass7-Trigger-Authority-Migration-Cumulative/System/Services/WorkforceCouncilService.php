<?php

declare(strict_types=1);

namespace App\Extensions\TitanAIWorkforce\System\Services;

use App\Extensions\TitanAIWorkforce\System\Enums\WorkforceTier;
use App\Extensions\TitanAIWorkforce\System\Jobs\ProcessWorkforceTaskJob;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceMember;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceTask;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceOrganisationPolicyRegistry;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceRoleRegistry;
use InvalidArgumentException;

final class WorkforceCouncilService
{
    public function __construct(private readonly WorkforceTaskService $tasks) {}

    public function convene(int $companyId, string $councilKey, array $context = []): WorkforceTask
    {
        $policy = WorkforceOrganisationPolicyRegistry::all()['councils'][$councilKey] ?? null;
        if (! is_array($policy)) {
            throw new InvalidArgumentException('Unknown Workforce council: ' . $councilKey);
        }
        $chair = $this->managerForRole($companyId, (string) ($policy['chair'] ?? 'operations-manager'));
        if (! $chair) {
            throw new InvalidArgumentException('Council chair is not active in this tenant.');
        }

        $period = $councilKey === 'daily_ops' ? now()->format('Y-m-d') : now()->format('o-W');
        $task = $this->tasks->create($companyId, [
            'division_id' => $chair->division_id,
            'team_id' => $chair->team_id,
            'assignee_member_id' => $chair->id,
            'manager_member_id' => $chair->manager_id,
            'origin_type' => 'workforce_council',
            'origin_id' => $councilKey . ':' . $period,
            'title' => (string) ($policy['name'] ?? $councilKey),
            'description' => (string) ($policy['purpose'] ?? 'Cross-functional Workforce coordination.'),
            'priority' => (int) ($context['priority'] ?? 70),
            'risk_level' => (string) ($context['risk_level'] ?? 'LOW'),
            'payload' => [
                'council_key' => $councilKey,
                'participants' => $policy['participants'] ?? [],
                'context' => $context,
                'decision_authority' => $policy['decision_authority'] ?? 'none',
            ],
            'idempotency_key' => 'council:' . $councilKey . ':' . $period,
            'metadata' => ['governed_coordination_only' => true, 'may_not_bypass_chain_of_command' => true],
        ], $chair);
        ProcessWorkforceTaskJob::dispatch($companyId, (int) $task->id);
        return $task;
    }

    private function managerForRole(int $companyId, string $roleKey): ?WorkforceMember
    {
        $definition = WorkforceRoleRegistry::find($roleKey);
        $roleId = $definition['role_id'] ?? null;
        return WorkforceMember::query()->forCompany($companyId)
            ->where('tier', WorkforceTier::Manager->value)
            ->where('is_active', true)
            ->where(function ($q) use ($roleKey, $roleId) {
                $q->where('key', $roleKey);
                if ($roleId) $q->orWhere('role_definition_id', $roleId);
            })->first();
    }
}
