<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime;

use App\Extensions\AIAgent\System\Triggers\ScheduleTriggerSignalDispatcher;

/** Workforce-owned compatibility scan for legacy Agent cron definitions. */
final class LegacyTriggerScanRuntime
{
    public const TRANSPORT = 'titan.agent-runtime.legacy-trigger-scan/1';

    public function __construct(private readonly ScheduleTriggerSignalDispatcher $dispatcher) {}

    /** @return array{accepted:bool,status:string,emitted:int,business_outcome_claimed:bool} */
    public function scan(): array
    {
        $count = $this->dispatcher->dispatchDue();
        return [
            'accepted' => true,
            'status' => 'scan_complete',
            'emitted' => $count,
            'business_outcome_claimed' => false,
        ];
    }
}
