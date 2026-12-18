<?php

declare(strict_types=1);

namespace App\Extensions\TitanPeople\System\Domain\People;

final readonly class Position
{
    public function __construct(
        public int $tenantCompanyId,
        public string $publicId,
        public string $name,
        public ?string $departmentPublicId = null,
    ) {}
}
