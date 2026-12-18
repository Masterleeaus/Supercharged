<?php

namespace App\Extensions\TitanPayroll\Providers;

use Illuminate\Support\ServiceProvider;

class ModuleServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $bindings = __DIR__.'/../Bootstrap/bindings.php';
        if (is_file($bindings)) {
            (require $bindings)($this->app);
        }

        $this->mergeConfigFrom(__DIR__.'/../config/features.php', 'payroll.features');
        $this->mergeConfigFrom(__DIR__.'/../config/workflows.php', 'payroll.workflows');
        $this->mergeConfigFrom(__DIR__.'/../config/notifications.php', 'payroll.notifications');
        $this->mergeConfigFrom(__DIR__.'/../config/cleaning.php', 'payroll.cleaning');
    }

    public function boot(): void
    {
        $this->loadMigrationsFrom(__DIR__.'/../Database/Migrations');
        $this->loadViewsFrom(__DIR__.'/../Resources/views', 'payroll');
        $this->loadTranslationsFrom(__DIR__.'/../Resources/lang', 'payroll');
    }
}
