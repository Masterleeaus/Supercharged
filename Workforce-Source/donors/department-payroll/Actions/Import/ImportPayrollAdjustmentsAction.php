<?php

namespace App\Extensions\TitanPayroll\Actions\Import;

use Illuminate\Support\Collection;
use App\Extensions\TitanPayroll\Services\Importers\PayrollAdjustmentImporter;

class ImportPayrollAdjustmentsAction
{
    public function __construct(private readonly PayrollAdjustmentImporter $importer) {}

    public function execute(string $csv): Collection
    {
        return $this->importer->parseCsv($csv);
    }
}
