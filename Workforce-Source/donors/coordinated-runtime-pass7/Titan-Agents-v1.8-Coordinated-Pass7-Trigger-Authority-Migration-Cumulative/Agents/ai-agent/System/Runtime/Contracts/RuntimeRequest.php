<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime\Contracts;

use App\Extensions\AIAgent\System\Runtime\AgentRuntimeProtocol;
use App\Extensions\AIAgent\System\Runtime\RuntimeIdentity;
use InvalidArgumentException;

final readonly class RuntimeRequest
{
    /** @param array<string,mixed> $payload @param array<int,string> $toolPermissions @param array<string,mixed> $metadata */
    public function __construct(
        public RuntimeIdentity $identity,
        public string $instruction,
        public array $payload = [],
        public array $toolPermissions = [],
        public array $metadata = [],
        public string $responseMode = 'json',
        public ?string $idempotencyKey = null,
    ) {
        if (trim($instruction) === '') {
            throw new InvalidArgumentException('Titan Agent Runtime request requires instruction.');
        }
        if (($identity->workforceMemberId ?? 0) < 1 || ($identity->workforceTaskId ?? 0) < 1) {
            throw new InvalidArgumentException('Titan Agent Runtime Workforce request requires member and task identity.');
        }
        if (trim((string) $identity->runtimeProfileId) === '') {
            throw new InvalidArgumentException('Titan Agent Runtime Workforce request requires the Workforce-selected runtime_profile_id.');
        }
    }

    /** @param array<string,mixed> $data */
    public static function fromArray(array $data): self
    {
        if (($data['protocol'] ?? null) !== AgentRuntimeProtocol::VERSION) {
            throw new InvalidArgumentException('Unsupported Titan Agent Runtime protocol.');
        }
        return new self(
            identity: RuntimeIdentity::fromArray((array) ($data['identity'] ?? [])),
            instruction: (string) ($data['instruction'] ?? ''),
            payload: (array) ($data['payload'] ?? []),
            toolPermissions: array_values(array_map('strval', (array) ($data['tool_permissions'] ?? []))),
            metadata: (array) ($data['metadata'] ?? []),
            responseMode: (string) ($data['response_mode'] ?? 'json'),
            idempotencyKey: isset($data['idempotency_key']) ? (string) $data['idempotency_key'] : null,
        );
    }

    /** @return array<string,mixed> */
    public function toArray(): array
    {
        return [
            'protocol' => AgentRuntimeProtocol::VERSION,
            'identity' => $this->identity->toArray(),
            'instruction' => $this->instruction,
            'payload' => $this->payload,
            'tool_permissions' => array_values(array_unique($this->toolPermissions)),
            'metadata' => $this->metadata,
            'response_mode' => $this->responseMode,
            'idempotency_key' => $this->idempotencyKey,
        ];
    }
}
