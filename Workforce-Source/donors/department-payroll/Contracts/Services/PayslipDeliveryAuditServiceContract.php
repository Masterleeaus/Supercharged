<?php

namespace App\Extensions\TitanPayroll\Contracts\Services;

use App\Extensions\TitanPayroll\Support\DTOs\PayslipDeliveryResult;
use App\Extensions\TitanPayroll\Support\DTOs\PayslipDocument;

interface PayslipDeliveryAuditServiceContract
{
    public function recordAttempt(PayslipDocument $document, array $employee, array $options = []): string;
    public function recordResult(string $deliveryId, PayslipDeliveryResult $result, array $meta = []): void;
    public function acknowledge(string $deliveryId, int $userId, array $meta = []): array;
}
