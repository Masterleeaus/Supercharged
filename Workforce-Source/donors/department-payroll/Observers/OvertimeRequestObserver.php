<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\OvertimeRequest;

class OvertimeRequestObserver
{

    public function creating(OvertimeRequest $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }

}
