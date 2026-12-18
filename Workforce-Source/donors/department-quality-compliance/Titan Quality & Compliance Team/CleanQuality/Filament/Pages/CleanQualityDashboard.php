<?php

namespace Modules\CleanQuality\Filament\Pages;

use Filament\Pages\Page;
use Modules\CleanQuality\Filament\Widgets\QualityScoreboard;

class CleanQualityDashboard extends Page
{
    protected static ?string $slug = 'clean-quality/dashboard';
    protected static ?string $navigationLabel = 'Quality Dashboard';
    protected static \BackedEnum|string|null $navigationIcon = 'heroicon-o-chart-bar';
    protected static \UnitEnum|string|null $navigationGroup = 'Quality';
    protected static ?int $navigationSort = 0;
    protected string $view = 'clean_quality::filament.pages.dashboard';

    public function getWidgets(): array
    {
        return [
            QualityScoreboard::class,
        ];
    }
}

