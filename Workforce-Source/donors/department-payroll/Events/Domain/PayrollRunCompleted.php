<?php

namespace App\Extensions\TitanPayroll\Events\Domain;

use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;
use App\Extensions\TitanPayroll\Support\DTOs\PayrollRunResult;

class PayrollRunCompleted
{
    use Dispatchable, SerializesModels;
    public function __construct(public readonly PayrollRunResult $result) {}
}
