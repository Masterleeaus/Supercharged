<?php
declare(strict_types=1);
$root=dirname(__DIR__,2); $f=$root.'/System/Workforce/PeopleSignalDetector.php'; if(!is_file($f)){fwrite(STDERR,"missing detector\n");exit(1);} require_once $f;
use App\Extensions\TitanPeople\System\Workforce\PeopleSignalDetector;
$d=new PeopleSignalDetector(); $a=$d->detect(['leave_balance_mismatch'=>true]); $b=$d->detect(['leave_balance_mismatch'=>true]); if($a!==$b||($a[0]['action']??'')==='approve'){fwrite(STDERR,"non deterministic/self approval\n");exit(1);} echo "PASS\n";