<?php

namespace App\Extensions\TitanPayroll\Listeners;

use App\Extensions\TitanPayroll\Entities\PayrollSetting;

class CompanyCreatedListener
{
    /**
     * Handle the event.
     *
     * @param  object  $event
     * @return void
     */
    public function handle($event)
    {
        $company = $event->company;
        PayrollSetting::addModuleSetting($company);
    }
}
