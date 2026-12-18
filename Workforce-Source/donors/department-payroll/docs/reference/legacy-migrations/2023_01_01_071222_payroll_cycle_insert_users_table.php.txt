<?php

use Modules\CRMCore\Models\Company;
use App\Models\User;
use App\Scopes\ActiveScope;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use App\Extensions\TitanPayroll\Entities\EmployeePayrollCycle;
use App\Extensions\TitanPayroll\Entities\PayrollCycle;

return new class extends Migration
{
    /**
     * Run the migrations.
     *
     * @return void
     */
    public function up(): void
    {
        // PASS48_PAYROLL_CYCLE_GUARD
        if (!Schema::hasTable('users') || !Schema::hasTable('payroll_cycles')) {
            return;
        }

        $users = DB::table('users')->select('id', 'company_id')->get();

        foreach ($users as $user) {
            if (empty($user->company_id)) {
                continue;
            }

            DB::table('payroll_cycles')->updateOrInsert(
                [
                    'user_id' => $user->id,
                    'company_id' => $user->company_id,
                ],
                [
                    'created_at' => now(),
                    'updated_at' => now(),
                ]
            );
        }
    }

    /**
     * Reverse the migrations.
     *
     * @return void
     */
    public function down()
    {
        Schema::table('salary_slips', function (Blueprint $table) {
            if (!Schema::hasColumn('salary_slips', 'salary_slips_currency_id_foreign')) {
                $table->dropForeign('salary_slips_currency_id_foreign')->nullable();
            }
            $table->dropColumn('currency_id');
        });
    }
};
