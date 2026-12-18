<?php

namespace App\Extensions\TitanPayroll\Contracts\Services;

interface PayrollSummaryServiceContract
{
    public function summarize(array $filters = []): array;
}
