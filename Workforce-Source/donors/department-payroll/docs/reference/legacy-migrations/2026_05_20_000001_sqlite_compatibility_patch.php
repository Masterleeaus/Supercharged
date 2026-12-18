<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        // SQLite compatibility shim migration.
        // Legacy MySQL ALTER/CHANGE migrations are skipped safely.
        if (DB::getDriverName() === 'sqlite') {
            return;
        }
    }

    public function down(): void
    {
        //
    }
};
