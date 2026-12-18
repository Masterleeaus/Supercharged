<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\SalarySlip;

class SalarySlipObserver
{

    public function saving(SalarySlip $model)
    {
        if (user()) {
            $model->last_updated_by = user()->id;
        }
    }

    public function creating(SalarySlip $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }

}
