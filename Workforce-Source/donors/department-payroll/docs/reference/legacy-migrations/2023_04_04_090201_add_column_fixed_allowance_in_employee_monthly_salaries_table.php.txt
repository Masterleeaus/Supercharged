<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     *
     * @return void
     */
    public function up()
    {
        Schema::table('employee_monthly_salaries', function (Blueprint $table) {
            if (!Schema::hasColumn('employee_monthly_salaries', 'fixed_allowance')) {
                $table->string('fixed_allowance')->after('basic_salary')->nullable();
            }
        });
    }

    /**
     * Reverse the migrations.
     *
     * @return void
     */
    public function down()
    {
        Schema::table('employee_monthly_salaries', function (Blueprint $table) {
            $table->dropColumn('fixed_allowance');
        });
    }
};
