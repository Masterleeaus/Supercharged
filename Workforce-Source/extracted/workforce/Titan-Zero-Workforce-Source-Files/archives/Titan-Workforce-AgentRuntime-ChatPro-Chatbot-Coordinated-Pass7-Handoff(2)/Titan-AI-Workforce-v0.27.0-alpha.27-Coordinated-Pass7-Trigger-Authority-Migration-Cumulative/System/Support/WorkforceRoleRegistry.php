<?php

declare(strict_types=1);

namespace App\Extensions\TitanAIWorkforce\System\Support;

final class WorkforceRoleRegistry
{
    public static function all(): array
    {
        if (! function_exists('app')) return [];
        return app(WorkforceManifestRegistry::class)->roles();
    }

    public static function keyed(): array
    {
        $out = [];
        foreach (self::all() as $role) $out[(string) $role['key']] = $role;
        return $out;
    }

    public static function find(string $keyOrRoleId): ?array
    {
        foreach (self::all() as $role) {
            if (($role['key'] ?? null) === $keyOrRoleId || ($role['role_id'] ?? null) === $keyOrRoleId) return $role;
            if (in_array($keyOrRoleId, $role['aliases'] ?? [], true)) return $role;
        }
        return null;
    }

    public static function forVertical(string $vertical): array
    {
        return array_values(array_filter(self::all(), static function (array $role) use ($vertical): bool {
            $verticals = $role['activation']['verticals'] ?? ['all'];
            return in_array('all', $verticals, true) || in_array($vertical, $verticals, true);
        }));
    }
}
