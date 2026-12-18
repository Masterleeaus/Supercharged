<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\EmployeeMonthlySalary;

class EmployeeMonthlySalaryObserver
{

    public function creating(EmployeeMonthlySalary $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }

}
