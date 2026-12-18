<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime;

use App\Domains\Engine\Enums\EngineEnum;
use App\Domains\Entity\Enums\EntityEnum;

final readonly class RuntimeProfile
{
    /** @param array<string,mixed> $providerPolicy @param array<string,mixed> $modelPolicy @param array<string,mixed> $memoryPolicy @param array<string,mixed> $channelBehavior @param list<string> $informationalTools @param array<string,mixed> $reasoningConfig */
    public function __construct(
        public string $id,
        public string $systemPrompt,
        public ?string $persona = null,
        public ?string $fingerprint = null,
        public ?EngineEnum $engine = null,
        public ?EntityEnum $model = null,
        public bool $webSearch = false,
        public bool $memoryEnabled = true,
        public bool $includeUserMemory = false,
        public int $historyTurns = 12,
        public array $providerPolicy = [],
        public array $modelPolicy = [],
        public array $memoryPolicy = [],
        public array $channelBehavior = [],
        public array $informationalTools = [],
        public array $reasoningConfig = [],
    ) {}
}
