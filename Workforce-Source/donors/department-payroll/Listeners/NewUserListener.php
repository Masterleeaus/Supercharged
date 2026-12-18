<?php

namespace App\Extensions\TitanPayroll\Listeners;

use App\Events\NewUserEvent;
use App\Extensions\TitanPayroll\Entities\EmployeePayrollCycle;
use App\Extensions\TitanPayroll\Entities\PayrollCycle;

class NewUserListener
{
    public function handle(NewUserEvent $event)
    {
        $payrollCycle = PayrollCycle::first();

        if ($payrollCycle && $event->user->company) {
            EmployeePayrollCycle::firstOrCreate([
                'user_id' => $event->user->id,
                'company_id' => $event->user->company->id,
                'payroll_cycle_id' => $payrollCycle->id,
            ]);
        }
    }
}
