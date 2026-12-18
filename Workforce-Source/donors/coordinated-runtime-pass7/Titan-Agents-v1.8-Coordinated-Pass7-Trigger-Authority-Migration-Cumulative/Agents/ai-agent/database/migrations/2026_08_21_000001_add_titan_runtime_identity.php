<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $this->addColumns('ext_ai_agent_workflows', ['company_id', 'workforce_member_id', 'runtime_profile_id']);
        $this->addColumns('ext_ai_agent_channels', ['company_id', 'workforce_member_id', 'runtime_profile_id']);
        $this->addColumns('ext_ai_agent_memories', ['company_id', 'workforce_member_id', 'runtime_profile_id']);
        $this->addColumns('ext_ai_agent_knowledge_sources', ['company_id', 'workforce_member_id', 'runtime_profile_id']);
        $this->addColumns('ext_ai_agent_avatars', ['company_id', 'workforce_member_id', 'runtime_profile_id']);
        $this->addColumns('ext_ai_agent_conversations', $this->lineageColumns());
        $this->addColumns('ext_ai_agent_messages', $this->lineageColumns());
        $this->addColumns('ext_ai_agent_workflow_runs', $this->lineageColumns());

        if (Schema::hasTable('users') && Schema::hasColumn('users', 'company_id')) {
            foreach (['ext_ai_agent_workflows', 'ext_ai_agent_channels', 'ext_ai_agent_memories', 'ext_ai_agent_knowledge_sources', 'ext_ai_agent_avatars'] as $table) {
                $this->backfillCompanyFromUser($table);
            }
        }

        // Child rows inherit company identity from their nearest already-owned parent. Unknown
        // legacy rows stay NULL and therefore cannot be selected through canonical company scopes.
        $this->backfillFromParent('ext_ai_agent_conversations', 'channel_id', 'ext_ai_agent_channels');
        $this->backfillFromParent('ext_ai_agent_workflow_runs', 'workflow_id', 'ext_ai_agent_workflows');
        $this->backfillFromParent('ext_ai_agent_messages', 'conversation_id', 'ext_ai_agent_conversations');
        $this->backfillFromParent('ext_ai_agent_messages', 'channel_id', 'ext_ai_agent_channels');
    }

    public function down(): void
    {
        foreach (['ext_ai_agent_workflows', 'ext_ai_agent_channels', 'ext_ai_agent_memories', 'ext_ai_agent_knowledge_sources', 'ext_ai_agent_avatars'] as $table) {
            $this->dropColumns($table, ['company_id', 'workforce_member_id', 'runtime_profile_id']);
        }
        foreach (['ext_ai_agent_conversations', 'ext_ai_agent_messages', 'ext_ai_agent_workflow_runs'] as $table) {
            $this->dropColumns($table, $this->lineageColumns());
        }
    }

    private function lineageColumns(): array
    {
        return [
            'company_id', 'user_id', 'workforce_member_id', 'workforce_task_id', 'runtime_profile_id',
            'source_extension', 'capability', 'capability_variant', 'vertical', 'workflow_ref',
            'trace_id', 'correlation_id', 'causation_id',
        ];
    }

    private function addColumns(string $tableName, array $columns): void
    {
        if (! Schema::hasTable($tableName)) {
            return;
        }
        Schema::table($tableName, function (Blueprint $table) use ($tableName, $columns): void {
            foreach ($columns as $column) {
                if (Schema::hasColumn($tableName, $column)) {
                    continue;
                }
                match ($column) {
                    'company_id', 'user_id', 'workforce_member_id', 'workforce_task_id' => $table->unsignedBigInteger($column)->nullable()->index(),
                    'trace_id', 'correlation_id', 'causation_id' => $table->uuid($column)->nullable()->index(),
                    'vertical' => $table->string($column, 80)->nullable()->index(),
                    'runtime_profile_id' => $table->string($column, 120)->nullable()->index(),
                    'source_extension' => $table->string($column, 120)->nullable()->index(),
                    default => $table->string($column, 190)->nullable(),
                };
            }
        });
    }

    private function dropColumns(string $tableName, array $columns): void
    {
        if (! Schema::hasTable($tableName)) {
            return;
        }
        $existing = array_values(array_filter($columns, fn (string $column): bool => Schema::hasColumn($tableName, $column)));
        if ($existing !== []) {
            Schema::table($tableName, fn (Blueprint $table) => $table->dropColumn($existing));
        }
    }

    private function backfillCompanyFromUser(string $tableName): void
    {
        if (! Schema::hasTable($tableName) || ! Schema::hasColumn($tableName, 'user_id')) {
            return;
        }
        DB::table($tableName)->whereNull('company_id')->whereNotNull('user_id')->orderBy('id')->chunkById(250, function ($rows) use ($tableName): void {
            $userIds = collect($rows)->pluck('user_id')->filter()->unique()->values();
            $companies = DB::table('users')->whereIn('id', $userIds)->pluck('company_id', 'id');
            foreach ($rows as $row) {
                $companyId = (int) ($companies[$row->user_id] ?? 0);
                if ($companyId > 0) {
                    DB::table($tableName)->where('id', $row->id)->update(['company_id' => $companyId]);
                }
            }
        });
    }

    private function backfillFromParent(string $child, string $parentKey, string $parent): void
    {
        if (! Schema::hasTable($child) || ! Schema::hasTable($parent) || ! Schema::hasColumn($child, $parentKey)) {
            return;
        }
        DB::table($child)->whereNull('company_id')->whereNotNull($parentKey)->orderBy('id')->chunkById(250, function ($rows) use ($child, $parentKey, $parent): void {
            $parentIds = collect($rows)->pluck($parentKey)->filter()->unique()->values();
            $companies = DB::table($parent)->whereIn('id', $parentIds)->pluck('company_id', 'id');
            foreach ($rows as $row) {
                $companyId = (int) ($companies[$row->{$parentKey}] ?? 0);
                if ($companyId > 0) {
                    DB::table($child)->where('id', $row->id)->update(['company_id' => $companyId]);
                }
            }
        });
    }
};
