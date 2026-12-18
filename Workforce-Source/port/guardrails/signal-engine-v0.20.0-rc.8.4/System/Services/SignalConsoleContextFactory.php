<?php

declare(strict_types=1);

namespace App\Extensions\TitanSignalEngine\System\Services;

use App\Extensions\TitanSignalEngine\System\Data\SignalActor;
use App\Extensions\TitanSignalEngine\System\Data\SignalConsoleRequest;
use App\Extensions\TitanSignalEngine\System\Data\SignalContext;
use App\Extensions\TitanSignalEngine\System\Data\SignalEnvelope;
use Illuminate\Http\Request;
use InvalidArgumentException;

final class SignalConsoleContextFactory
{
    public function forAdmin(Request $request, SignalConsoleRequest $consoleRequest): SignalContext
    {
        $user = $request->user();
        if ($user === null) {
            throw new InvalidArgumentException('Authenticated admin context is required.');
        }
        $actorId = 'user:' . (string) ($user->getAuthIdentifier() ?? 'unknown');
        $sessionId = $request->hasSession() ? $request->session()->getId() : null;
        $permissions = [
            'signal.system.read',
            'signal.tenant.read',
            'signal.tenant.emit',
            'signal.anomaly.manage',
            'signal.retention.manage',
            'signal.redact',
            'signal.console.manage',
            'signal.health.read',
            'signal.delivery.redrive',
        ];

        if ($consoleRequest->scope === SignalEnvelope::SCOPE_SYSTEM) {
            return new SignalContext(
                SignalEnvelope::SCOPE_SYSTEM,
                null,
                new SignalActor($actorId, 'human', null, 'titan-auth', $sessionId),
                $permissions,
            );
        }

        $companyId = $consoleRequest->companyId;
        if (! is_int($companyId) || $companyId < 1) {
            throw new InvalidArgumentException('A valid company_id is required for company-scoped Signal Console access.');
        }

        $isAdmin = method_exists($user, 'isAdmin') && (bool) $user->isAdmin();
        $userCompanyId = null;
        $candidate = method_exists($user, 'getAttribute') ? $user->getAttribute('company_id') : ($user->company_id ?? null);
        if (is_numeric($candidate) && (int) $candidate > 0) {
            $userCompanyId = (int) $candidate;
        }
        if (! $isAdmin && $userCompanyId !== $companyId) {
            throw new InvalidArgumentException('Requested Signal Console company does not match the authenticated company boundary.');
        }

        return new SignalContext(
            SignalEnvelope::SCOPE_TENANT,
            $companyId,
            new SignalActor($actorId, 'human', null, 'titan-auth', $sessionId),
            $permissions,
        );
    }

    public function forTenant(Request $request): SignalContext
    {
        $user = $request->user();
        if ($user === null) {
            throw new InvalidArgumentException('Authenticated tenant context is required.');
        }
        $companyId = $this->companyId($user);
        $actorId = 'user:' . (string) ($user->getAuthIdentifier() ?? 'unknown');
        $sessionId = $request->hasSession() ? $request->session()->getId() : ('session:' . substr(hash('sha256', $actorId), 0, 24));

        return SignalContext::tenantHuman($companyId, $actorId, $sessionId, 'titan-auth');
    }

    private function companyId(object $user): int
    {
        foreach (['company_id'] as $field) {
            $value = $user->{$field} ?? null;
            if (is_numeric($value) && (int) $value > 0) {
                return (int) $value;
            }
        }

        throw new InvalidArgumentException('The authenticated user does not expose a company_id required by Signal Console.');
    }
}
