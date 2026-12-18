<?php

namespace App\Extensions\TitanPayroll\Contracts\Services;

use App\Extensions\TitanPayroll\Support\DTOs\PayslipDocument;

interface PayslipAccessLinkServiceContract
{
    public function temporaryLink(PayslipDocument $document, array $employee = [], array $options = []): ?string;
    public function verify(string $token): array;
}
