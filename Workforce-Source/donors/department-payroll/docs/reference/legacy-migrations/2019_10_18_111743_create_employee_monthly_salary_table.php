<?php

use Illuminate\Support\Facades\DB;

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

        // PASS47 SQLITE SAFE ALTER GUARD
        if (DB::getDriverName() === 'sqlite') {
            return;
        }

        if (!Schema::hasTable('employee_monthly_salaries')) {
        Schema::create('employee_monthly_salaries', function (Blueprint $table) {
            $table->bigIncrements('id');
            $table->integer('user_id')->unsigned();
            $table->foreign('user_id')->references('id')->on('users')->onDelete('cascade');

            $table->string('amount')->default('0');
            $table->enum('type', ['initial', 'increment', 'decrement'])->default('initial');

            $table->date('date')->nullable();
            $table->timestamps();
        });
        }

    }

    /**
     * Reverse the migrations.
     *
     * @return void
     */
    public function down()
    {
        Schema::dropIfExists('employee_monthly_salaries');
    }
};
