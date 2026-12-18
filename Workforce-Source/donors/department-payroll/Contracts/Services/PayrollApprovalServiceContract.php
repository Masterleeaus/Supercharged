<?php

namespace App\Extensions\TitanPayroll\Contracts\Services;

use App\Extensions\TitanPayroll\Entities\PayrollRun;

interface PayrollApprovalServiceContract
{
    public function submit(PayrollRun $run, ?int $actorId = null): PayrollRun;

    public function approve(PayrollRun $run, int $actorId, ?string $comment = null): PayrollRun;

    public function reject(PayrollRun $run, int $actorId, string $comment): PayrollRun;
}
