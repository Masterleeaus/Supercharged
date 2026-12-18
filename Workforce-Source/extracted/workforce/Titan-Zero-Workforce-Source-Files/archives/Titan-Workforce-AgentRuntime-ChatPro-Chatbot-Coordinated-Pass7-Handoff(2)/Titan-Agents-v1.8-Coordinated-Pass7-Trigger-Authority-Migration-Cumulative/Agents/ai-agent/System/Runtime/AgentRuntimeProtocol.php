<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime;

final class AgentRuntimeProtocol
{
    public const VERSION = 'titan.agent-runtime/1';
    public const EXECUTION_AUTHORITY = 'none';
    public const RESPONSE_STATUSES = ['completed', 'needs_input', 'tool_proposal', 'unavailable', 'failed'];

    private function __construct() {}
}
