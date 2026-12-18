<?php

namespace App\Extensions\TitanPayroll\Actions\Automation;

use Carbon\CarbonInterface;
use App\Extensions\TitanPayroll\Contracts\Actions\GeneratePayrollContract;
use App\Extensions\TitanPayroll\Contracts\Services\PayrollRunServiceContract;
use App\Extensions\TitanPayroll\Support\DTOs\PayrollRunResult;

class RunPayrollAction implements GeneratePayrollContract
{
    public function __construct(private readonly PayrollRunServiceContract $service) {}
    public function execute(int $companyId, CarbonInterface $from, CarbonInterface $to, ?array $userIds = null, array $options = []): PayrollRunResult
    {
        return $this->service->run($companyId, $from, $to, $userIds, $options);
    }
}
