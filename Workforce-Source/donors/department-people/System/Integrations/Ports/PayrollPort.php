<?php
declare(strict_types=1);
namespace App\Extensions\TitanPeople\System\Integrations\Ports;
interface PayrollPort { public function payrollStatus(int $tenantCompanyId,string $workerPublicId): array; }
