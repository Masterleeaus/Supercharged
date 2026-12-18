<?php

use Illuminate\Database\Schema\Blueprint;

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

// PASS45_ALLOWED_PERMISSIONS_GUARD
        if (Schema::hasTable('permissions') && !Schema::hasColumn('permissions', 'allowed_permissions')) {
            Schema::table('permissions', function (Blueprint $table) {
                $table->integer('allowed_permissions')->nullable()->default(5);
            });
        }

if (Schema::hasTable('permissions') && Schema::hasColumn('permissions', 'allowed_permissions')) {
            Permission::where('name', 'view_payroll')->update(['allowed_permissions' => 5]);
                }
if (Schema::hasTable('permissions') && Schema::hasColumn('permissions', 'allowed_permissions')) {
            Permission::where('name', 'add_payroll')->update(['allowed_permissions' => 5]);
                }
if (Schema::hasTable('permissions') && Schema::hasColumn('permissions', 'allowed_permissions')) {
            Permission::where('name', 'edit_payroll')->update(['allowed_permissions' => 5]);
                }
if (Schema::hasTable('permissions') && Schema::hasColumn('permissions', 'allowed_permissions')) {
            Permission::where('name', 'delete_payroll')->update(['allowed_permissions' => 5]);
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
