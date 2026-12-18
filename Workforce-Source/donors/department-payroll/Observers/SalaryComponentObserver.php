<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\SalaryComponent;

class SalaryComponentObserver
{
    public function creating(SalaryComponent $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }
}
