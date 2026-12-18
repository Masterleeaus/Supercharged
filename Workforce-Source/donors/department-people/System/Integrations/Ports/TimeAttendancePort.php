<?php
declare(strict_types=1);
namespace App\Extensions\TitanPeople\System\Integrations\Ports;
interface TimeAttendancePort { public function attendanceSummary(int $tenantCompanyId,string $workerPublicId,string $from,string $to): array; }
