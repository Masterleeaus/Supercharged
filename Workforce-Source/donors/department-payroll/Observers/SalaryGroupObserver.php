<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\SalaryGroup;

class SalaryGroupObserver
{
    public function creating(SalaryGroup $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }
}
