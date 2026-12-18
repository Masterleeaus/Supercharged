<?php

declare(strict_types=1);
namespace App\Extensions\TitanPayroll\System\Integrations\Rewind;
final class PayrollRewindSourceAdapter
{
    public const CONTRACT_VERSION='1.0';
    public function descriptor(): array
    {
        return ['id'=>'titan-payroll.run-facts','contract_version'=>self::CONTRACT_VERSION,'tenant_key'=>'tenant_company_id','classification'=>'SENSITIVE','privacy'=>'minimized','historical_retrieval'=>true];
    }
}
