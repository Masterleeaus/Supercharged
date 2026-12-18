<?php
declare(strict_types=1);
$root=dirname(__DIR__,2);
$required=['System/Signals/PeopleEventOutbox.php','System/Signals/PeopleEvent.php','System/Rewind/PeopleRewindProjector.php'];
foreach($required as $f){if(!is_file($root.'/'.$f)){fwrite(STDERR,"missing $f\n");exit(1);}}
require_once $root.'/System/Signals/PeopleEvent.php'; require_once $root.'/System/Signals/PeopleEventOutbox.php';
use App\Extensions\TitanPeople\System\Signals\PeopleEvent; use App\Extensions\TitanPeople\System\Signals\PeopleEventOutbox;
$out=new PeopleEventOutbox(); $e=new PeopleEvent(7,'worker.lifecycle.changed','pub_worker_1',['status'=>'active','email'=>'secret@example.test'],'evt-1');
$r=$out->append($e); if(str_contains(json_encode($r),'secret@example.test')){fwrite(STDERR,"PII leaked\n");exit(1);} if(($r['tenant_company_id']??null)!==7){exit(1);} echo "PASS\n";