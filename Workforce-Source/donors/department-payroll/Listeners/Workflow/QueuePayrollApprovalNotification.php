<?php

namespace App\Extensions\TitanPayroll\Listeners\Workflow;

use Illuminate\Contracts\Queue\ShouldQueue;
use App\Extensions\TitanPayroll\Events\Workflow\PayrollRunSubmitted;

/** @deprecated Donor listener retained only for compatibility. Canonical runtime uses Titan Communications. */
class QueuePayrollApprovalNotification implements ShouldQueue
{
    public function handle(PayrollRunSubmitted $event): void
    {
        // Intentionally no provider side effect. The canonical governed workflow owns
        // the Communications delivery intent and tenant-scoped recipient resolution.
    }
}
