<?php

namespace Modules\Complaint\Filament\Infolists;

use Filament\Infolists\Components\TextEntry;
use Filament\Schemas\Schema;

class ComplaintInfolist
{
    public static function make(Schema $schema): Schema
    {
        return $schema->components([
            TextEntry::make('subject'),
            TextEntry::make('status')->badge(),
            TextEntry::make('priority')->badge(),
            TextEntry::make('resolution_outcome')->placeholder('Pending resolution'),
            TextEntry::make('created_at')->dateTime(),
        ]);
    }
}
