<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime;

use Closure;
use LogicException;

final class RuntimeIdentityContext
{
    private static ?RuntimeIdentity $current = null;

    public static function current(): RuntimeIdentity
    {
        return self::$current ?? throw new LogicException('Titan Agent Runtime identity context has not been restored.');
    }

    public static function currentOrNull(): ?RuntimeIdentity
    {
        return self::$current;
    }

    public static function runWith(RuntimeIdentity $identity, Closure $callback): mixed
    {
        $previous = self::$current;
        if ($previous !== null && $previous->companyId !== $identity->companyId) {
            throw new LogicException('Titan Agent Runtime cannot switch company_id inside an active runtime scope.');
        }
        self::$current = $identity;
        try {
            return $callback();
        } finally {
            self::$current = $previous;
        }
    }
}
