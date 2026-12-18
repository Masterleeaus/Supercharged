<?php

namespace App\Extensions\TitanPayroll\Observers;

use App\Extensions\TitanPayroll\Entities\PayrollSetting;

class PayrollSettingObserver
{
    public function creating(PayrollSetting $model)
    {
        if (company()) {
            $model->company_id = company()->id;
        }
    }
}
