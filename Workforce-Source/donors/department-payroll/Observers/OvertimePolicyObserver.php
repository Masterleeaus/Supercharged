<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\OvertimePolicy;
use App\Extensions\TitanPayroll\Entities\PayCode;

class OvertimePolicyObserver
{

    public function creating(OvertimePolicy $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }

}
