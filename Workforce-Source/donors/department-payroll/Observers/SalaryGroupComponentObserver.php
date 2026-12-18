<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\SalaryGroupComponent;

class SalaryGroupComponentObserver
{
    public function creating(SalaryGroupComponent $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }
}
