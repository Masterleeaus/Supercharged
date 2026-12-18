<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime\Contracts;

use App\Extensions\AIAgent\System\Runtime\AgentRuntimeProtocol;
use InvalidArgumentException;

final readonly class RuntimeResponse
{
    /** @param array<string,mixed> $output @param array<int,RuntimeToolProposal> $toolProposals @param array<string,mixed> $metadata */
    public function __construct(
        public string $status,
        public array $output = [],
        public array $toolProposals = [],
        public ?RuntimeFailure $failure = null,
        public ?string $runUuid = null,
        public array $metadata = [],
    ) {
        if (! in_array($status, AgentRuntimeProtocol::RESPONSE_STATUSES, true)) {
            throw new InvalidArgumentException('Unsupported Titan Agent Runtime response status.');
        }
        if ($status === 'failed' && $failure === null) {
            throw new InvalidArgumentException('Failed runtime response requires failure details.');
        }
    }

    /** @return array<string,mixed> */
    public function toArray(): array
    {
        return [
            'protocol' => AgentRuntimeProtocol::VERSION,
            'status' => $this->status,
            'run_uuid' => $this->runUuid,
            'output' => $this->output,
            'tool_proposals' => array_map(static fn (RuntimeToolProposal $p): array => $p->toArray(), $this->toolProposals),
            'failure' => $this->failure?->toArray(),
            'metadata' => $this->metadata,
            'authoritative_business_execution' => false,
        ];
    }
}
