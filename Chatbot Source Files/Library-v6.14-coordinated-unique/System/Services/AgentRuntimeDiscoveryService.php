<?php

declare(strict_types=1);

namespace App\Extensions\Chatbot\System\Services;

use App\Extensions\Chatbot\System\Support\AgentRuntimeProtocol;
use Throwable;

final class AgentRuntimeDiscoveryService
{
    /** @return array<string,mixed> */
    public function descriptor(): array
    {
        $transport = AgentRuntimeProtocol::TRANSPORT;
        if (! app()->bound($transport)) {
            return ['installed' => false, 'available' => false, 'protocol' => AgentRuntimeProtocol::VERSION, 'transport' => $transport, 'mode' => 'discovery-only'];
        }
        try {
            $service = app($transport);
            $descriptor = method_exists($service, 'descriptor') ? (array) $service->descriptor() : [];
            return array_merge($descriptor, ['installed' => true, 'available' => true, 'protocol' => AgentRuntimeProtocol::VERSION, 'transport' => $transport, 'mode' => 'discovery-only']);
        } catch (Throwable $e) {
            report($e);
            return ['installed' => true, 'available' => false, 'protocol' => AgentRuntimeProtocol::VERSION, 'transport' => $transport, 'mode' => 'discovery-only'];
        }
    }

    public function available(): bool { return (bool) ($this->descriptor()['available'] ?? false); }
}
