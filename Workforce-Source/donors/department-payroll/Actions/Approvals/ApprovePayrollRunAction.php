<?php

namespace App\Extensions\TitanPayroll\Actions\Approvals;

use App\Extensions\TitanPayroll\Contracts\Services\PayrollApprovalServiceContract;
use App\Extensions\TitanPayroll\Entities\PayrollRun;

class ApprovePayrollRunAction
{
    public function __construct(private readonly PayrollApprovalServiceContract $approvals) {}

    public function execute(PayrollRun $run, int $actorId, ?string $comment = null): PayrollRun
    {
        return $this->approvals->approve($run, $actorId, $comment);
    }
}
