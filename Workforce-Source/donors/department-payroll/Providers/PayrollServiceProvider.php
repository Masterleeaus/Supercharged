<?php

namespace App\Extensions\TitanPayroll\Providers;

use Illuminate\Support\ServiceProvider;
use App\Extensions\TitanPayroll\Services\Domain\CleanerShiftReconciliationService;
use App\Extensions\TitanPayroll\Services\Reporting\PayrollSummaryService;
use App\Extensions\TitanPayroll\Services\Security\EmployeePayslipAccessTokenService;
use App\Extensions\TitanPayroll\Services\Domain\PayrollRunGuardService;
use App\Extensions\TitanPayroll\Contracts\Services\CleanerShiftReconciliationServiceContract;
use App\Extensions\TitanPayroll\Contracts\Services\PayrollSummaryServiceContract;
use App\Extensions\TitanPayroll\Contracts\Services\EmployeePayslipAccessTokenServiceContract;
use App\Extensions\TitanPayroll\Contracts\Services\PayrollRunGuardServiceContract;
use App\Extensions\TitanPayroll\Console\Commands\RetryFailedPayslipDeliveriesCommand;
use App\Extensions\TitanPayroll\Console\Commands\PayrollMvpDiagnosticsCommand;
use App\Extensions\TitanPayroll\Console\ActivateModuleCommand;
use App\Extensions\TitanPayroll\Console\Commands\PayrollDiagnosticsCommand;
use App\Extensions\TitanPayroll\Actions\Automation\RunPayrollAction;
use App\Extensions\TitanPayroll\Contracts\Actions\GeneratePayrollContract;
use App\Extensions\TitanPayroll\Contracts\Repositories\SalarySlipRepositoryContract;
use App\Extensions\TitanPayroll\Contracts\Services\PayrollCalculationServiceContract;
use App\Extensions\TitanPayroll\Contracts\Services\PayrollRunServiceContract;
use App\Extensions\TitanPayroll\Contracts\Services\PayslipDeliveryServiceContract;
use App\Extensions\TitanPayroll\Contracts\Services\PayslipAccessLinkServiceContract;
use App\Extensions\TitanPayroll\Contracts\Services\PayslipDeliveryAuditServiceContract;
use App\Extensions\TitanPayroll\Contracts\Services\PayslipPreferenceServiceContract;
use App\Extensions\TitanPayroll\Contracts\Workflows\PayrollWorkflowContract;
use App\Extensions\TitanPayroll\Repositories\Eloquent\SalarySlipRepository;
use App\Extensions\TitanPayroll\Services\Core\PayrollCalculationService;
use App\Extensions\TitanPayroll\Services\Core\PayrollRunService;
use App\Extensions\TitanPayroll\Services\Notifications\PayslipDeliveryService;
use App\Extensions\TitanPayroll\Services\Notifications\PayslipDeliveryAuditService;
use App\Extensions\TitanPayroll\Services\Notifications\PayslipPreferenceService;
use App\Extensions\TitanPayroll\Services\Security\PayslipAccessLinkService;
use App\Extensions\TitanPayroll\Workflows\Definitions\PayrollApprovalWorkflow;

class PayrollServiceProvider extends ServiceProvider
{
    /**
     * Boot the application events.
     *
     * @return void
     */
    public function boot()
    {
        $this->registerTranslations();
        $this->registerConfig();
        $this->registerViews();
        $this->loadMigrationsFrom(__DIR__.'/../Database/Migrations');
        $this->commands([
            ActivateModuleCommand::class,
            PayrollDiagnosticsCommand::class,
            PayrollMvpDiagnosticsCommand::class,
            RetryFailedPayslipDeliveriesCommand::class,
        ]);
    }

    /**
     * Register the service provider.
     *
     * @return void
     */
    public function register()
    {
        $this->app->register(RouteServiceProvider::class);

        $this->app->bind(PayrollCalculationServiceContract::class, PayrollCalculationService::class);
        $this->app->bind(PayrollRunServiceContract::class, PayrollRunService::class);
        $this->app->bind(PayslipDeliveryServiceContract::class, PayslipDeliveryService::class);
        $this->app->bind(PayslipDeliveryAuditServiceContract::class, PayslipDeliveryAuditService::class);
        $this->app->bind(PayslipPreferenceServiceContract::class, PayslipPreferenceService::class);
        $this->app->bind(PayslipAccessLinkServiceContract::class, PayslipAccessLinkService::class);
        $this->app->bind(SalarySlipRepositoryContract::class, SalarySlipRepository::class);
        $this->app->bind(GeneratePayrollContract::class, RunPayrollAction::class);
        $this->app->bind(PayrollWorkflowContract::class, PayrollApprovalWorkflow::class);
        $this->app->bind(CleanerShiftReconciliationServiceContract::class, CleanerShiftReconciliationService::class);
        $this->app->bind(PayrollSummaryServiceContract::class, PayrollSummaryService::class);
        $this->app->bind(EmployeePayslipAccessTokenServiceContract::class, EmployeePayslipAccessTokenService::class);
        $this->app->bind(PayrollRunGuardServiceContract::class, PayrollRunGuardService::class);
    }

    /**
     * Register config.
     *
     * @return void
     */
    protected function registerConfig()
    {
        $this->publishes([
            __DIR__.'/../config/config.php' => config_path('payroll.php'),
        ], 'config');
        $this->mergeConfigFrom(
            __DIR__.'/../config/config.php', 'payroll'
        );

        $this->mergeConfigFrom(
            module_path('payroll', 'config/xss_ignore.php'),
            'payroll::xss_ignore'
        );

        $this->mergeConfigFrom(__DIR__.'/../config/compliance.php', 'payroll.compliance');
        $this->mergeConfigFrom(__DIR__.'/../config/tax.php', 'payroll.tax');
    }

    /**
     * Register views.
     *
     * @return void
     */
    public function registerViews()
    {
        $viewPath = resource_path('views/modules/payroll');

        $sourcePath = __DIR__.'/../Resources/views';

        $this->publishes([
            $sourcePath => $viewPath,
        ], 'views');

        $this->loadViewsFrom([$sourcePath], 'payroll');
    }

    /**
     * Register translations.
     *
     * @return void
     */
    public function registerTranslations()
    {
        $langPath = resource_path('lang/modules/payroll');

        if (is_dir($langPath)) {
            $this->loadTranslationsFrom($langPath, 'payroll');

        } else {
            $this->loadTranslationsFrom(__DIR__.'/../Resources/lang', 'payroll');
        }
    }

    /**
     * Register an additional directory of factories.
     *
     * @return void
     */
    public function registerFactories()
    {
        if (! app()->environment('production') && $this->app->runningInConsole()) {
            app(Factory::class)->load(__DIR__.'/../Database/Factories');
        }
    }

    /**
     * Get the services provided by the provider.
     *
     * @return array
     */
    public function provides()
    {
        return [
            PayrollCalculationServiceContract::class,
            PayrollRunServiceContract::class,
            PayslipDeliveryServiceContract::class,
            SalarySlipRepositoryContract::class,
            GeneratePayrollContract::class,
            PayrollWorkflowContract::class,
            CleanerShiftReconciliationServiceContract::class,
            PayrollSummaryServiceContract::class,
            EmployeePayslipAccessTokenServiceContract::class,
            PayrollRunGuardServiceContract::class,
        ];
    }
}
