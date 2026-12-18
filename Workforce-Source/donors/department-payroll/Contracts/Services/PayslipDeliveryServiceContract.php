<?php

namespace App\Extensions\TitanPayroll\Contracts\Services;

use App\Extensions\TitanPayroll\Support\DTOs\PayslipDeliveryResult;
use App\Extensions\TitanPayroll\Support\DTOs\PayslipDocument;

interface PayslipDeliveryServiceContract
{
    public function deliver(PayslipDocument $document, array $employee = [], array $options = []): PayslipDeliveryResult;
}
