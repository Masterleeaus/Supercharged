<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime\Contracts;

use InvalidArgumentException;

final readonly class RuntimeToolProposal
{
    /** @param array<string,mixed> $arguments @param array<int,string> $evidenceRefs */
    public function __construct(
        public string $capability,
        public ?string $capabilityVariant = null,
        public array $arguments = [],
        public ?float $confidence = null,
        public array $evidenceRefs = [],
    ) {
        if (trim($capability) === '') {
            throw new InvalidArgumentException('Runtime tool proposal requires capability.');
        }
        if ($confidence !== null && ($confidence < 0 || $confidence > 1)) {
            throw new InvalidArgumentException('Runtime tool confidence must be between 0 and 1.');
        }
    }

    /** @return array<string,mixed> */
    public function toArray(): array
    {
        return [
            'capability' => $this->capability,
            'capability_variant' => $this->capabilityVariant,
            'arguments' => $this->arguments,
            'confidence' => $this->confidence,
            'evidence_refs' => array_values($this->evidenceRefs),
            'requires_governance' => true,
            'execution_claimed' => false,
        ];
    }
}
