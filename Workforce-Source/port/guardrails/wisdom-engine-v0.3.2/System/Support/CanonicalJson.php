<?php

declare(strict_types=1);

namespace App\Extensions\TitanWisdomEngine\System\Support;

use JsonException;

final class CanonicalJson
{
    /** @param mixed $value */
    public static function encode(mixed $value): string
    {
        return json_encode(
            self::normalize($value),
            JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION
        );
    }

    /** @param mixed $value */
    public static function hash(mixed $value): string
    {
        return hash('sha256', self::encode($value));
    }

    /** @param mixed $value
     *  @return mixed
     */
    private static function normalize(mixed $value): mixed
    {
        if (!is_array($value)) {
            return $value;
        }

        if (array_is_list($value)) {
            return array_map(self::normalize(...), $value);
        }

        ksort($value, SORT_STRING);
        foreach ($value as $key => $item) {
            $value[$key] = self::normalize($item);
        }

        return $value;
    }
}
