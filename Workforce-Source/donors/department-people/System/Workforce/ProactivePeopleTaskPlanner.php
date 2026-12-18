<?php
declare(strict_types=1);
namespace App\Extensions\TitanPeople\System\Workforce;
final class ProactivePeopleTaskPlanner { public function plan(int $tenantCompanyId,string $signal,string $subjectPublicId,array $facts=[]): array { $basis=$tenantCompanyId.'|'.$signal.'|'.$subjectPublicId.'|'.json_encode($facts,JSON_UNESCAPED_SLASHES); return ['tenant_company_id'=>$tenantCompanyId,'signal'=>$signal,'subject_public_id'=>$subjectPublicId,'facts'=>$facts,'idempotency_key'=>'people:'.hash('sha256',$basis),'requires_governance'=>true,'execution'=>'command_bus']; } }
