<?php

namespace App\Extensions\TitanPayroll\Providers;

use App\Events\NewCompanyCreatedEvent;
use App\Events\NewUserEvent;
use Illuminate\Foundation\Support\Providers\EventServiceProvider as ServiceProvider;
use App\Extensions\TitanPayroll\Entities\EmployeeMonthlySalary;
use App\Extensions\TitanPayroll\Entities\EmployeePayrollCycle;
use App\Extensions\TitanPayroll\Entities\OvertimePolicy;
use App\Extensions\TitanPayroll\Entities\OvertimePolicyEmployee;
use App\Extensions\TitanPayroll\Entities\OvertimeRequest;
use App\Extensions\TitanPayroll\Entities\PayCode;
use App\Extensions\TitanPayroll\Entities\PayrollSetting;
use App\Extensions\TitanPayroll\Entities\SalaryComponent;
use App\Extensions\TitanPayroll\Entities\SalaryGroup;
use App\Extensions\TitanPayroll\Entities\SalaryGroupComponent;
use App\Extensions\TitanPayroll\Entities\SalaryPaymentMethod;
use App\Extensions\TitanPayroll\Entities\SalarySlip;
use App\Extensions\TitanPayroll\Entities\SalaryTds;
use App\Extensions\TitanPayroll\Listeners\CompanyCreatedListener;
use App\Extensions\TitanPayroll\Listeners\NewUserListener;
use App\Extensions\TitanPayroll\Observers\EmployeeMonthlySalaryObserver;
use App\Extensions\TitanPayroll\Observers\EmployeePayrollCycleObserver;
use App\Extensions\TitanPayroll\Observers\OvertimePolicyEmployeeObserver;
use App\Extensions\TitanPayroll\Observers\OvertimePolicyObserver;
use App\Extensions\TitanPayroll\Observers\OvertimeRequestObserver;
use App\Extensions\TitanPayroll\Observers\PayCodeObserver;
use App\Extensions\TitanPayroll\Observers\PayrollSettingObserver;
use App\Extensions\TitanPayroll\Observers\SalaryComponentObserver;
use App\Extensions\TitanPayroll\Observers\SalaryGroupComponentObserver;
use App\Extensions\TitanPayroll\Observers\SalaryGroupObserver;
use App\Extensions\TitanPayroll\Observers\SalaryPaymentMethodObserver;
use App\Extensions\TitanPayroll\Observers\SalarySlipObserver;
use App\Extensions\TitanPayroll\Observers\SalaryTdsObserver;

class EventServiceProvider extends ServiceProvider
{
    protected $listen = [
        NewCompanyCreatedEvent::class => [CompanyCreatedListener::class],
        NewUserEvent::class => [NewUserListener::class],
    ];

    protected $observers = [
        EmployeePayrollCycle::class => [EmployeePayrollCycleObserver::class],
        PayrollSetting::class => [PayrollSettingObserver::class],
        SalaryComponent::class => [SalaryComponentObserver::class],
        SalaryGroupComponent::class => [SalaryGroupComponentObserver::class],
        SalaryGroup::class => [SalaryGroupObserver::class],
        SalarySlip::class => [SalarySlipObserver::class],
        SalaryPaymentMethod::class => [SalaryPaymentMethodObserver::class],
        SalaryTds::class => [SalaryTdsObserver::class],
        PayCode::class => [PayCodeObserver::class],
        OvertimePolicy::class => [OvertimePolicyObserver::class],
        OvertimePolicyEmployee::class => [OvertimePolicyEmployeeObserver::class],
        OvertimeRequest::class => [OvertimeRequestObserver::class],
        EmployeeMonthlySalary::class => [EmployeeMonthlySalaryObserver::class],
    ];
}
