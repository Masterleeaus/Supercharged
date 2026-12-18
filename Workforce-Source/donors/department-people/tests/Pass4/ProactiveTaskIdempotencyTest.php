<?php
declare(strict_types=1);
$root=dirname(__DIR__,2); $f=$root.'/System/Workforce/ProactivePeopleTaskPlanner.php'; if(!is_file($f)){fwrite(STDERR,"missing planner\n");exit(1);} require_once $f;
use App\Extensions\TitanPeople\System\Workforce\ProactivePeopleTaskPlanner;
$p=new ProactivePeopleTaskPlanner(); $x=$p->plan(9,'leave.anomaly','pub_worker_2',['severity'=>'medium']); $y=$p->plan(9,'leave.anomaly','pub_worker_2',['severity'=>'medium']); if($x['idempotency_key']!==$y['idempotency_key']||$x['tenant_company_id']!==9||empty($x['requires_governance'])){exit(1);} echo "PASS\n";