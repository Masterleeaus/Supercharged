<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\PayCode;

class PayCodeObserver
{

    public function creating(PayCode $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }

}
