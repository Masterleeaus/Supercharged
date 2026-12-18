<?php

declare(strict_types=1);

namespace App\Extensions\TitanPayroll\Filament\Plugin;

use Filament\Contracts\Plugin;
use Filament\Panel;
use Filament\Pages\Page;
use Filament\Resources\Resource;
use Filament\Widgets\Widget;

class PayrollPlugin implements Plugin
{
    public function getId(): string
    {
        return 'payroll';
    }

    public function register(Panel $panel): void
    {
        $resources = $this->existing(Resource::class, [
            \App\Extensions\TitanPayroll\Filament\Resources\CleanerPayrollRunResource::class,
        ]);

        $pages = $this->existing(Page::class, [
            \App\Extensions\TitanPayroll\Filament\Pages\CleaningPayrollSettingsPage::class,
        ]);

        $widgets = $this->existing(Widget::class, [
            \App\Extensions\TitanPayroll\Filament\Widgets\CleanerPayrollKpiWidget::class,
            \App\Extensions\TitanPayroll\Filament\Widgets\PayrollRunOverviewWidget::class,
        ]);

        if ($resources !== []) {
            $panel->resources($resources);
        }

        if ($pages !== []) {
        // PASS14: disabled panel page registration; Filament v4 rejects raw class-string pages.
        }

        if ($widgets !== []) {
            $panel->widgets($widgets);
        }
    }

    public function boot(Panel $panel): void
    {
        //
    }

    public static function make(): static
    {
        return app(static::class);
    }

    /**
     * @param  class-string  $requiredParent
     * @param  array<int, class-string>  $classes
     * @return array<int, class-string>
     */
    private function existing(string $requiredParent, array $classes): array
    {
        return array_values(array_filter(
            $classes,
            static fn (string $class): bool => class_exists($class) && is_subclass_of($class, $requiredParent)
        ));
    }
}
