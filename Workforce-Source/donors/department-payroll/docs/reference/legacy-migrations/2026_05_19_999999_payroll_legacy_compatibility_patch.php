<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('permissions')) {
            if (!Schema::hasColumn('permissions', 'allowed_permissions')) {
                Schema::table('permissions', function (Blueprint $table) {
                    $table->integer('allowed_permissions')->nullable()->default(5);
                });
            }

            if (!Schema::hasColumn('permissions', 'guard_name')) {
                Schema::table('permissions', function (Blueprint $table) {
                    $table->string('guard_name')->default('web');
                });
            }
        }

        foreach (['payrolls', 'employee_monthly_salaries', 'salary_slips'] as $tableName) {
            if (Schema::hasTable($tableName)) {
                foreach (['owned_by', 'created_by', 'updated_by'] as $column) {
                    if (!Schema::hasColumn($tableName, $column)) {
                        Schema::table($tableName, function (Blueprint $table) use ($column) {
                            $table->unsignedBigInteger($column)->nullable()->default(0);
                        });
                    }
                }
            }
        }
    }

    public function down(): void
    {
        // Compatibility migration intentionally does not remove columns.
    }
};
