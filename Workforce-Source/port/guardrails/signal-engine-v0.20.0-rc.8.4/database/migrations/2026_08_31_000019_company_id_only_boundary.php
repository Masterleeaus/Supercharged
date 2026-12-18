<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    /**
     * company_id is Titan Zero's sole canonical company boundary.
     * tenant_key is retained only as a mirrored compatibility column for old readers.
     */
    public function up(): void
    {
        $tables = [
            'titan_signal_pulse_rollups', 'titan_signal_pulse_trace_metrics',
            'titan_signal_pulse_trace_event_counts', 'titan_signal_pulse_causation_refs',
            'titan_signal_trace_evaluations', 'titan_signal_anomalies',
            'titan_signal_event_lifecycle', 'titan_signal_event_overlays',
            'titan_signal_archive_batches', 'titan_signal_lifecycle_audit',
            'titan_signal_archive_catalog', 'titan_signal_prune_previews',
            'titan_signal_trace_assignments', 'titan_signal_pulse_projection_freshness',
            'titan_signal_pulse_command_receipts',
        ];

        foreach ($tables as $table) {
            if (!Schema::hasTable($table) || !Schema::hasColumn($table, 'company_id')) continue;
            // Backfill canonical boundary from the legacy compatibility mirror only where needed.
            if (Schema::hasColumn($table, 'tenant_key')) {
                DB::table($table)->whereNull('company_id')->where('tenant_key', '>', 0)
                    ->update(['company_id' => DB::raw('tenant_key')]);
            }
        }

        $this->replaceUnique('titan_signal_pulse_rollups', 'tspr_bucket_dimension_uq', ['granularity','bucket_start','scope','company_id','dimension','dimension_value'], 'tspr_company_bucket_dimension_uq');
        $this->replaceUnique('titan_signal_pulse_trace_metrics', 'tsptm_trace_scope_uq', ['trace_id','scope','company_id'], 'tsptm_trace_company_uq');
        $this->replaceUnique('titan_signal_pulse_trace_event_counts', 'tsptec_trace_type_uq', ['trace_id','event_type','scope','company_id'], 'tsptec_trace_type_company_uq');
        $this->replaceUnique('titan_signal_trace_evaluations', 'tste_trace_profile_uq', ['trace_id','scope','company_id','profile_key','profile_version'], 'tste_trace_profile_company_uq');
        $this->replaceUnique('titan_signal_trace_assignments', 'tsta_trace_profile_uq', ['trace_id','scope','company_id','profile_key','profile_version'], 'tsta_trace_profile_company_uq');
        $this->replaceUnique('titan_signal_pulse_projection_freshness', 'tsppf_scope_dimension_uq', ['scope','company_id','dimension','dimension_value'], 'tsppf_company_dimension_uq');
    }

    public function down(): void
    {
        // Deliberately non-destructive. Reintroducing tenant_key as an authority boundary is forbidden.
    }

    private function replaceUnique(string $table, string $legacy, array $columns, string $canonical): void
    {
        if (!Schema::hasTable($table)) return;
        try { Schema::table($table, fn (Blueprint $t) => $t->dropUnique($legacy)); } catch (\Throwable) {}
        try { Schema::table($table, fn (Blueprint $t) => $t->unique($columns, $canonical)); } catch (\Throwable) {}
    }
};
