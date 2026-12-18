<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\OvertimePolicyEmployee;

class OvertimePolicyEmployeeObserver
{

    public function creating(OvertimePolicyEmployee $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }

}
