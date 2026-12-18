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

        if (!Schema::hasTable('salary_components')) {
        Schema::create('salary_components', function (Blueprint $table) {
            $table->bigIncrements('id');
            $table->string('component_name');
            $table->enum('component_type', ['earning', 'deduction']);
            $table->string('component_value');
            $table->enum('value_type', ['fixed', 'percent']);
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
        Schema::dropIfExists('salary_components');
    }
};
