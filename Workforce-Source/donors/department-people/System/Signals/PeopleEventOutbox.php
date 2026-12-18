<?php
declare(strict_types=1);
namespace App\Extensions\TitanPeople\System\Signals;
final class PeopleEventOutbox { private const SAFE=['status','effective_date','leave_type','severity','department_public_id','location_public_id','reason_code']; public function append(PeopleEvent $e): array { $facts=array_intersect_key($e->facts,array_flip(self::SAFE)); return ['event_id'=>$e->eventId,'tenant_company_id'=>$e->tenantCompanyId,'event_type'=>$e->type,'subject_public_id'=>$e->subjectPublicId,'facts'=>$facts,'published_at'=>null]; } }
