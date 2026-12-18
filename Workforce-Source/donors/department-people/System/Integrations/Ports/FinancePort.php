<?php
declare(strict_types=1);
namespace App\Extensions\TitanPeople\System\Integrations\Ports;
interface FinancePort { public function peopleCostSummary(int $tenantCompanyId,string $workerPublicId): array; }
