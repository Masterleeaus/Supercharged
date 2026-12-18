<?php

declare(strict_types=1);

namespace App\Extensions\TitanAICore\System\Security;

use App\Extensions\TitanAICore\System\DTO\RuntimeContext;
use App\Extensions\TitanAICore\System\Exceptions\SecurityContextException;

final class TenantRuntimeGuard
{
    public function assertTenant(string $resourceCompanyId, RuntimeContext $runtimeContext): void
    {
        if ($resourceCompanyId !== '' && hash_equals($runtimeContext->companyId, $resourceCompanyId)) {
            return;
        }

        throw new SecurityContextException(
            'CROSS_TENANT_ACCESS_DENIED',
            'The requested resource is outside the authenticated tenant boundary.'
        );
    }
}
