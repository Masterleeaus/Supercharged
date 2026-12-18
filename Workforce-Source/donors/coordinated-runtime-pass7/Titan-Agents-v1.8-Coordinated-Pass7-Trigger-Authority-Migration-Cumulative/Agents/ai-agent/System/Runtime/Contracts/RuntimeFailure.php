<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime\Contracts;

final readonly class RuntimeFailure
{
    /** @param array<string,mixed> $details */
    public function __construct(public string $code, public string $message, public bool $retryable = false, public array $details = []) {}

    /** @return array<string,mixed> */
    public function toArray(): array
    {
        return ['code' => $this->code, 'message' => $this->message, 'retryable' => $this->retryable, 'details' => $this->details];
    }
}
