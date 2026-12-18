<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime;

use App\Extensions\AIAgent\System\Runtime\Contracts\RuntimeRequest;

final class TitanAgentRuntimeTransport
{
    public function __construct(private readonly TitanAgentRuntime $runtime) {}

    /** @param array<string,mixed> $payload @return array<string,mixed> */
    public function execute(array $payload): array
    {
        return $this->runtime->execute(RuntimeRequest::fromArray($payload))->toArray();
    }

    /** @param array<string,mixed> $payload @param callable(string,array<string,mixed>):void $onEvent @return array<string,mixed> */
    public function stream(array $payload, callable $onEvent): array
    {
        return $this->runtime->stream(RuntimeRequest::fromArray($payload), $onEvent)->toArray();
    }
}
