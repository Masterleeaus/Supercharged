<?php

declare(strict_types=1);

namespace App\Extensions\AIChatPro\System\Runtime;

use InvalidArgumentException;

/**
 * Surface-side knowledge of the shared wire protocol only. AI Chat Pro does not
 * become the runtime or execution authority in this pass.
 */
final class AgentRuntimeProtocol
{
    public const VERSION = 'titan.agent-runtime/1';
    public const TRANSPORT = 'titan.agent-runtime.transport/1';

    /** @param array<string,mixed> $envelope */
    public static function assertEnvelope(array $envelope, RuntimeIdentity $identity): void
    {
        if (($envelope['protocol'] ?? null) !== self::VERSION) {
            throw new InvalidArgumentException('Unsupported Titan Agent Runtime protocol.');
        }
        $incomingCompany = (int) (($envelope['identity']['company_id'] ?? 0));
        if ($incomingCompany < 1 || $incomingCompany !== $identity->companyId) {
            throw new InvalidArgumentException('AI Chat Pro runtime envelope company boundary mismatch.');
        }
        if (($envelope['authoritative_business_execution'] ?? false) === true) {
            throw new InvalidArgumentException('AI Chat Pro cannot accept Agent Runtime business execution claims.');
        }
    }

    /** @param array<string,mixed> $descriptor */
    public static function assertDescriptor(array $descriptor): void
    {
        if (($descriptor['protocol'] ?? null) !== self::VERSION) {
            throw new InvalidArgumentException('AI Chat Pro discovered an incompatible Agent Runtime descriptor.');
        }
        if (($descriptor['execution_authority'] ?? null) !== 'none') {
            throw new InvalidArgumentException('AI Chat Pro requires proposal-only Agent Runtime execution authority.');
        }
    }

    private function __construct() {}
}
