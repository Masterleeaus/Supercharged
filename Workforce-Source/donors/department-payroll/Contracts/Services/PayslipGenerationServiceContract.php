<?php

namespace App\Extensions\TitanPayroll\Contracts\Services;

use App\Extensions\TitanPayroll\Support\DTOs\PayslipDocument;
use App\Extensions\TitanPayroll\Support\DTOs\PayrollCalculationResult;

interface PayslipGenerationServiceContract
{
    public function build(PayrollCalculationResult $result, array $employee = [], array $company = []): PayslipDocument;
}
