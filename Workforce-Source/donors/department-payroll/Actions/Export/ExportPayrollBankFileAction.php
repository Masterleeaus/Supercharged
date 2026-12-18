<?php

namespace App\Extensions\TitanPayroll\Actions\Export;

use App\Extensions\TitanPayroll\Entities\PayrollRun;
use App\Extensions\TitanPayroll\Services\Exporters\PayrollBankFileExporter;

class ExportPayrollBankFileAction
{
    public function __construct(private readonly PayrollBankFileExporter $exporter) {}

    public function execute(PayrollRun $run): string
    {
        return $this->exporter->toCsv($run);
    }
}
