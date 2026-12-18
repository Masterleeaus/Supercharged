<?php
declare(strict_types=1);
namespace App\Extensions\TitanPeople\System\Workforce;
final class PeopleSignalDetector { public function detect(array $facts): array { $out=[]; if(($facts['leave_balance_mismatch']??false)===true)$out[]=['signal'=>'people.leave.balance_anomaly','action'=>'escalate','risk'=>'MEDIUM']; if(($facts['lifecycle_overdue']??false)===true)$out[]=['signal'=>'people.lifecycle.overdue','action'=>'recommend_review','risk'=>'HIGH']; ksort($out); return $out; } }
