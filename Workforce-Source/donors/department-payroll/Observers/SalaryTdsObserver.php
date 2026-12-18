<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\SalaryTds;

class SalaryTdsObserver
{
    public function creating(SalaryTds $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }
}
