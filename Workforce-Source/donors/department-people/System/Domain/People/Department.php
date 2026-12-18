<?php

declare(strict_types=1);

namespace App\Extensions\TitanPeople\System\Domain\People;

final readonly class Department
{
    public function __construct(
        public int $tenantCompanyId,
        public string $publicId,
        public string $name,
        public ?string $parentPublicId = null,
    ) {}
}
