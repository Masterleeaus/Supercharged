<?php

declare(strict_types=1);

namespace App\Extensions\TitanAutonomy\System\Enums;

enum AutonomyLevel: int
{
    case Manual = 0;
    case Assist = 1;
    case SemiAuto = 2;
    case Auto = 3;
    case Predictive = 4;

    public function key(): string
    {
        return match ($this) {
            self::Manual => 'manual',
            self::Assist => 'assist',
            self::SemiAuto => 'semi_auto',
            self::Auto => 'auto',
            self::Predictive => 'predictive',
        };
    }

    public static function fromKey(string $key): self
    {
        return match (strtolower(trim($key))) {
            'manual', 'suggest' => self::Manual, // legacy `suggest` accepted only at the compatibility boundary
            'assist' => self::Assist,
            'semi_auto', 'semi-autonomous', 'semi_autonomous' => self::SemiAuto,
            'auto', 'autonomous' => self::Auto,
            'predictive', 'trusted_auto' => self::Predictive, // legacy persisted level
            default => self::Manual,
        };
    }

    public function next(): ?self
    {
        return match ($this) {
            self::Manual => self::Assist,
            self::Assist => self::SemiAuto,
            self::SemiAuto => self::Auto,
            self::Auto => self::Predictive,
            self::Predictive => null,
        };
    }
}
