<?php

declare(strict_types=1);

namespace App\Extensions\TitanAIWorkforce\System\Services;

use App\Extensions\TitanAIWorkforce\System\Enums\WorkforceRelationshipType;
use App\Extensions\TitanAIWorkforce\System\Enums\WorkforceTier;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceMember;
use App\Extensions\TitanAIWorkforce\System\Models\WorkforceRelationship;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceManifestRegistry;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Persistent tenant organisational graph.
 *
 * The graph records organisational relationships only. Delegation/substitution
 * never transfers capability, Risk, Assurance or Autonomy authority.
 */
final class WorkforceGraphService
{
    public function __construct(private readonly WorkforceManifestRegistry $registry) {}
    public function relate(WorkforceMember $source, WorkforceMember $target, WorkforceRelationshipType $type, array $metadata = []): WorkforceRelationship
    {
        $this->assertSameTenant($source, $target);
        if ((int) $source->id === (int) $target->id) {
            throw new InvalidArgumentException('A Workforce Member cannot relate to itself for '.$type->value.'.');
        }

        if ($type === WorkforceRelationshipType::ReportsTo) {
            $this->assertNoReportingCycle($source, $target);
        }
        if (in_array($type, [WorkforceRelationshipType::DelegatesTo, WorkforceRelationshipType::SubstitutesFor], true)) {
            if (($metadata['authority_inherited'] ?? false) !== false) {
                throw new InvalidArgumentException('Delegation/substitution authority_inherited must be false.');
            }
            $metadata['authority_inherited'] = false;
            $metadata['requires_existing_autonomy'] = true;
        }

        return WorkforceRelationship::query()->updateOrCreate([
            'company_id' => $source->company_id,
            'source_member_id' => $source->id,
            'target_member_id' => $target->id,
            'relationship_type' => $type->value,
        ], ['is_active' => true, 'metadata' => $metadata]);
    }

    public function setManager(WorkforceMember $member, WorkforceMember $manager): void
    {
        $this->assertSameTenant($member, $manager);
        if ((int) $member->id === (int) $manager->id) {
            throw new InvalidArgumentException('A Workforce Member cannot manage itself.');
        }
        if ((int) $manager->tier !== WorkforceTier::Manager->value) {
            throw new InvalidArgumentException('Reporting manager must be an active Tier 1 Manager instance.');
        }
        if (! $manager->is_active) {
            throw new InvalidArgumentException('Reporting manager must be active.');
        }
        $definition = null;
        if ((string) ($member->role_owner_extension ?? '') !== '' && (string) ($member->role_definition_id ?? '') !== '') {
            $definition = $this->registry->findOwnedRole((string) $member->role_owner_extension, (string) $member->role_definition_id);
        }
        if (is_array($definition)) {
            $expectedManagerRole = trim((string) ($definition['reports_to'] ?? $definition['parent_manager'] ?? ''));
            if ($expectedManagerRole === '') {
                throw new InvalidArgumentException('This RoleDefinition does not permit an assigned Workforce Manager.');
            }
            if ((string) $manager->role_owner_extension !== (string) $definition['owner_extension']
                || (string) $manager->role_definition_id !== $expectedManagerRole) {
                throw new InvalidArgumentException('Reporting manager violates the extension-owned RoleDefinition reports_to contract.');
            }
        }
        $this->assertNoReportingCycle($member, $manager);

        DB::transaction(function () use ($member, $manager): void {
            $oldManagerIds = WorkforceRelationship::query()
                ->forCompany((int) $member->company_id)
                ->where('source_member_id', $member->id)
                ->where('relationship_type', WorkforceRelationshipType::ReportsTo->value)
                ->where('is_active', true)
                ->pluck('target_member_id')
                ->map(fn ($id) => (int) $id)
                ->all();

            WorkforceRelationship::query()
                ->forCompany((int) $member->company_id)
                ->where('source_member_id', $member->id)
                ->where('relationship_type', WorkforceRelationshipType::ReportsTo->value)
                ->update(['is_active' => false]);

            if ($oldManagerIds !== []) {
                WorkforceRelationship::query()
                    ->forCompany((int) $member->company_id)
                    ->whereIn('source_member_id', $oldManagerIds)
                    ->where('target_member_id', $member->id)
                    ->whereIn('relationship_type', [WorkforceRelationshipType::Manages->value, WorkforceRelationshipType::ReviewsFor->value])
                    ->update(['is_active' => false]);
            }

            $member->forceFill(['manager_id' => $manager->id])->save();
            $this->relate($member, $manager, WorkforceRelationshipType::ReportsTo, ['source' => 'explicit_manager_assignment']);
            $this->relate($manager, $member, WorkforceRelationshipType::Manages, ['source' => 'explicit_manager_assignment']);
            $this->relate($manager, $member, WorkforceRelationshipType::ReviewsFor, ['source' => 'explicit_manager_assignment']);
        });
    }

    public function deactivateRelationship(WorkforceRelationship $relationship): WorkforceRelationship
    {
        $relationship->forceFill(['is_active' => false])->save();
        return $relationship->refresh();
    }

    /** Rejects both the proposed cycle and any pre-existing corrupt manager loop. */
    public function assertNoReportingCycle(WorkforceMember $member, WorkforceMember $manager): void
    {
        $this->assertSameTenant($member, $manager);
        $targetId = (int) $member->id;
        $cursor = $manager;
        $visited = [];

        for ($depth = 0; $depth < 128; $depth++) {
            $cursorId = (int) $cursor->id;
            if ($cursorId === $targetId) {
                throw new InvalidArgumentException('REPORTING_CYCLE: manager assignment would create a reporting cycle.');
            }
            if (isset($visited[$cursorId])) {
                throw new InvalidArgumentException('REPORTING_CYCLE: existing reporting hierarchy contains a cycle.');
            }
            $visited[$cursorId] = true;
            $nextId = (int) ($cursor->manager_id ?? 0);
            if ($nextId <= 0) return;
            $next = WorkforceMember::query()->forCompany((int) $member->company_id)->find($nextId);
            if (! $next) return;
            $cursor = $next;
        }

        throw new InvalidArgumentException('REPORTING_CYCLE: reporting hierarchy exceeded safe traversal depth.');
    }

    /** @return array{members:list<array>,relationships:list<array>} */
    public function snapshot(int $companyId): array
    {
        $members = WorkforceMember::query()->forCompany($companyId)
            ->orderBy('tier')->orderBy('id')->get()
            ->map(static fn (WorkforceMember $member): array => [
                'id' => (int) $member->id,
                'key' => (string) $member->key,
                'name' => (string) $member->name,
                'tier' => (int) $member->tier,
                'division_id' => $member->division_id ? (int) $member->division_id : null,
                'team_id' => $member->team_id ? (int) $member->team_id : null,
                'manager_id' => $member->manager_id ? (int) $member->manager_id : null,
                'role_owner_extension' => $member->role_owner_extension,
                'role_definition_id' => $member->role_definition_id,
                'lifecycle_state' => is_object($member->lifecycle_state) ? $member->lifecycle_state->value : $member->lifecycle_state,
                'status' => is_object($member->status) ? $member->status->value : $member->status,
                'is_active' => (bool) $member->is_active,
            ])->values()->all();

        $relationships = WorkforceRelationship::query()->forCompany($companyId)
            ->where('is_active', true)->orderBy('id')->get()
            ->map(static fn (WorkforceRelationship $relationship): array => [
                'id' => (int) $relationship->id,
                'from_member_id' => (int) $relationship->source_member_id,
                'to_member_id' => (int) $relationship->target_member_id,
                'type' => is_object($relationship->relationship_type) ? $relationship->relationship_type->value : (string) $relationship->relationship_type,
                'metadata' => $relationship->metadata ?? [],
            ])->values()->all();

        return ['members' => $members, 'relationships' => $relationships];
    }

    private function assertSameTenant(WorkforceMember $source, WorkforceMember $target): void
    {
        if ((int) $source->company_id !== (int) $target->company_id) {
            throw new InvalidArgumentException('Cross-tenant organisational relationship rejected.');
        }
    }
}
