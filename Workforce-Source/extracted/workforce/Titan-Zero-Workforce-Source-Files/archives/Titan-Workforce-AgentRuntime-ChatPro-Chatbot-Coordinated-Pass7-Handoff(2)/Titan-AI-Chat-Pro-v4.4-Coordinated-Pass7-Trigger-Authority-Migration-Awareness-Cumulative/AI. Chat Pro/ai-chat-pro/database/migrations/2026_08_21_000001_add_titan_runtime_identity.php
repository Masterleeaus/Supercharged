<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('ext_ai_chat_pro_connectors') && ! Schema::hasColumn('ext_ai_chat_pro_connectors', 'company_id')) {
            Schema::table('ext_ai_chat_pro_connectors', function (Blueprint $table): void {
                $table->unsignedBigInteger('company_id')->nullable()->after('user_id')->index();
            });
        }

        if (Schema::hasTable('ext_ai_chat_pro_connectors') && Schema::hasTable('users') && Schema::hasColumn('users', 'company_id')) {
            DB::table('ext_ai_chat_pro_connectors')->whereNull('company_id')->whereNotNull('user_id')->orderBy('id')->chunkById(250, function ($rows): void {
                $userIds = collect($rows)->pluck('user_id')->filter()->unique()->values();
                $companies = DB::table('users')->whereIn('id', $userIds)->pluck('company_id', 'id');
                foreach ($rows as $row) {
                    $companyId = (int) ($companies[$row->user_id] ?? 0);
                    if ($companyId > 0) {
                        DB::table('ext_ai_chat_pro_connectors')->where('id', $row->id)->update(['company_id' => $companyId]);
                    }
                }
            });
        }

        if (! Schema::hasTable('ext_ai_chat_pro_runtime_contexts')) {
            Schema::create('ext_ai_chat_pro_runtime_contexts', function (Blueprint $table): void {
                $table->id();
                $table->unsignedBigInteger('chat_id')->unique();
                $table->unsignedBigInteger('company_id')->index();
                $table->unsignedBigInteger('user_id')->nullable()->index();
                $table->unsignedBigInteger('workforce_member_id')->nullable()->index();
                $table->string('workforce_role_id', 160)->nullable();
                $table->unsignedBigInteger('workforce_task_id')->nullable()->index();
                $table->string('runtime_profile_id', 120)->nullable()->index();
                $table->string('channel_id', 120)->nullable()->index();
                $table->string('source_extension', 120)->nullable()->index();
                $table->string('capability', 190)->nullable();
                $table->string('capability_variant', 190)->nullable();
                $table->string('vertical', 80)->nullable()->index();
                $table->string('workflow_ref', 160)->nullable();
                $table->uuid('trace_id')->nullable()->index();
                $table->uuid('correlation_id')->nullable()->index();
                $table->uuid('causation_id')->nullable()->index();
                $table->timestamps();
                $table->index(['company_id', 'user_id'], 'aicp_runtime_company_user_idx');
            });
        }

        if (Schema::hasTable('ext_ai_chat_pro_runtime_contexts')
            && Schema::hasTable('user_openai_chat')
            && Schema::hasTable('users')
            && Schema::hasColumn('users', 'company_id')) {
            DB::table('user_openai_chat')->whereNotNull('user_id')->orderBy('id')->chunkById(250, function ($rows): void {
                $userIds = collect($rows)->pluck('user_id')->filter()->unique()->values();
                $companies = DB::table('users')->whereIn('id', $userIds)->pluck('company_id', 'id');
                $now = now();
                $insert = [];
                foreach ($rows as $row) {
                    $companyId = (int) ($companies[$row->user_id] ?? 0);
                    if ($companyId < 1) {
                        continue;
                    }
                    $insert[] = [
                        'chat_id' => $row->id,
                        'company_id' => $companyId,
                        'user_id' => $row->user_id,
                        'source_extension' => 'ai-chat-pro',
                        'created_at' => $now,
                        'updated_at' => $now,
                    ];
                }
                if ($insert !== []) {
                    DB::table('ext_ai_chat_pro_runtime_contexts')->insertOrIgnore($insert);
                }
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('ext_ai_chat_pro_runtime_contexts');
        if (Schema::hasTable('ext_ai_chat_pro_connectors') && Schema::hasColumn('ext_ai_chat_pro_connectors', 'company_id')) {
            Schema::table('ext_ai_chat_pro_connectors', fn (Blueprint $table) => $table->dropColumn('company_id'));
        }
    }
};
