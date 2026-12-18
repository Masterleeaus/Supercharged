<?php

declare(strict_types=1);

namespace App\Extensions\TitanAutonomy\System\Infrastructure;

use App\Extensions\TitanAutonomy\System\Contracts\HostContextBridgeContract;
use App\Extensions\TitanAutonomy\System\Contracts\InteractionEngineBridgeContract;

final class InteractionEngineLiveBridge implements InteractionEngineBridgeContract
{
    public function __construct(private readonly object $interaction, private readonly HostContextBridgeContract $host) {}

    public function prepareJourney(string $capability, ?string $workflowKey, array $context): array
    {
        unset($context['company_id'],$context['tenant_id'],$context['tenant_company_id'],$context['tenantId'],$context['user_id'],$context['actor_id']);
        $context['company_id']=(string)$this->host->companyId();
        $context['actor_id']=(string)$this->host->userId();
        $context['user_id']=(string)$this->host->userId();
        $context['source_surface']='titan_autonomy';
        if (!method_exists($this->interaction, 'prepareJourney')) {
            throw new \RuntimeException('TITAN_APPS_INTERACTION_SERVICE_INVALID');
        }
        return $this->interaction->prepareJourney($capability,$workflowKey,$context);
    }
}
