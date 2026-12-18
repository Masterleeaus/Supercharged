<?php
declare(strict_types=1);
namespace App\Extensions\TitanPeople\System\Integrations\Ports;
interface SchedulingPort { public function workerAvailability(int $tenantCompanyId,string $workerPublicId): array; }
