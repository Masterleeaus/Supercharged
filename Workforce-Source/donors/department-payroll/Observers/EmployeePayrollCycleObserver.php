<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\EmployeePayrollCycle;

class EmployeePayrollCycleObserver
{
    public function creating(EmployeePayrollCycle $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }
}
