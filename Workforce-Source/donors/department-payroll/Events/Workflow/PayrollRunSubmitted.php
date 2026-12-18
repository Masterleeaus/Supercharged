<?php

namespace App\Extensions\TitanPayroll\Events\Workflow;

use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;
use App\Extensions\TitanPayroll\Entities\PayrollRun;

class PayrollRunSubmitted
{
    use Dispatchable, SerializesModels;

    public function __construct(public readonly PayrollRun $run) {}
}
