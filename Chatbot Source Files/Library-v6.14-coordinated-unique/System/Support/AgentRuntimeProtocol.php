<?php

declare(strict_types=1);

namespace App\Extensions\Chatbot\System\Support;

use InvalidArgumentException;

final class AgentRuntimeProtocol
{
    public const VERSION = 'titan.agent-runtime/1';
    public const TRANSPORT = 'titan.agent-runtime.transport/1';

    /** @param array<string,mixed> $response */
    public static function assertNonAuthoritativeResponse(array $response): void
    {
        if (($response['protocol'] ?? self::VERSION) !== self::VERSION) throw new InvalidArgumentException('Unsupported Titan Agent Runtime protocol.');
        if (($response['authoritative_business_execution'] ?? false) === true) throw new InvalidArgumentException('Chatbot rejects authoritative business execution claims from Agent Runtime.');
        foreach ((array) ($response['tool_proposals'] ?? []) as $proposal) {
            if (! is_array($proposal)) throw new InvalidArgumentException('Malformed runtime tool proposal.');
            if (($proposal['requires_governance'] ?? null) !== true || ($proposal['execution_claimed'] ?? null) !== false) {
                throw new InvalidArgumentException('Chatbot rejects ungoverned or executed runtime tool claims.');
            }
        }
    }
}
