<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\SalaryPaymentMethod;

class SalaryPaymentMethodObserver
{
    public function creating(SalaryPaymentMethod $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }
}
