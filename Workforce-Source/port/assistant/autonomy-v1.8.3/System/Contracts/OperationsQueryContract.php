<?php

declare(strict_types=1);

namespace App\Extensions\TitanAutonomy\System\Contracts;

interface OperationsQueryContract
{
    /** @return list<array<string,mixed>> */
    public function receipts(int $companyId, array $filters = [], int $limit = 100): array;
    public function receipt(int $companyId, string $correlationId): ?array;
    /** @return list<array<string,mixed>> */
    public function feedback(int $companyId, string $receiptPublicId, int $limit = 100): array;
}
