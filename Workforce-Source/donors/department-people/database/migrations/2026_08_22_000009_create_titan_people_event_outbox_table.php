<?php
declare(strict_types=1);
use Illuminate\Database\Migrations\Migration; use Illuminate\Database\Schema\Blueprint; use Illuminate\Support\Facades\Schema;
return new class extends Migration { public function up(): void { Schema::create('titan_people_event_outbox',function(Blueprint $t):void{$t->id();$t->unsignedBigInteger('tenant_company_id')->index();$t->uuid('event_id');$t->string('event_type',120);$t->string('subject_public_id',80);$t->json('facts');$t->timestamp('published_at')->nullable();$t->timestamps();$t->unique(['tenant_company_id','event_id']);}); } public function down():void{Schema::dropIfExists('titan_people_event_outbox');}};
