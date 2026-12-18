<?php

use Illuminate\Support\Facades\Schema;

use App\Models\Permission;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    /**
     * Run the migrations.
     *
     * @return void
     */
    public function up()
    {
        
        
        // PASS46_PERMISSION_GUARD_NAME_GUARD
        if (Schema::hasTable('permissions') && !Schema::hasColumn('permissions', 'guard_name')) {
            Schema::table('permissions', function (Blueprint $table) {
                $table->string('guard_name')->default('web');
            });
        }

// PASS46_ALLOWED_PERMISSIONS_GUARD
        if (Schema::hasTable('permissions') && !Schema::hasColumn('permissions', 'allowed_permissions')) {
            Schema::table('permissions', function (Blueprint $table) {
                $table->integer('allowed_permissions')->nullable()->default(5);
            });
        }

$viewPermission = Permission::where('name', 'view_payroll')->first();
        $addPermission = Permission::where('name', 'add_payroll')->first();

        if ($viewPermission) {
            Permission::where('name', 'add_payroll')->update(['name' => 'add_payroll_bkp']);

            $viewPermission->name = 'add_payroll';
            $addPermission->display_name = 'Add Payroll';
            $viewPermission->allowed_permissions = 5;
            $viewPermission->saveQuietly();

            $addPermission->name = 'view_payroll';
            $addPermission->display_name = 'View Payroll';
            $addPermission->saveQuietly();
        }

    }

    /**
     * Reverse the migrations.
     *
     * @return void
     */
    public function down()
    {
        //
    }
};
