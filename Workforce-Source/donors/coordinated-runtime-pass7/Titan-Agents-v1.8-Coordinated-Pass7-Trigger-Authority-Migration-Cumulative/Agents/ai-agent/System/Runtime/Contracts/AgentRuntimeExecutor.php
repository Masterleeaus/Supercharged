<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime\Contracts;

interface AgentRuntimeExecutor
{
    public function execute(RuntimeRequest $request): RuntimeResponse;
}
