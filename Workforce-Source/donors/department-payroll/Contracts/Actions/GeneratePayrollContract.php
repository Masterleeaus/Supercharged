<?php

namespace App\Extensions\TitanPayroll\Contracts\Actions;

use Carbon\CarbonInterface;
use App\Extensions\TitanPayroll\Support\DTOs\PayrollRunResult;

interface GeneratePayrollContract
{
    public function execute(int $companyId, CarbonInterface $from, CarbonInterface $to, ?array $userIds = null, array $options = []): PayrollRunResult;
}
