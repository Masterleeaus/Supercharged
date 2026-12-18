<?php

declare(strict_types=1);

namespace App\Extensions\TitanAutonomy\System\Infrastructure;

use App\Extensions\TitanAutonomy\System\Contracts\CommandBusBridgeContract;
use App\Extensions\TitanAutonomy\System\Contracts\HostContextBridgeContract;
use App\Extensions\TitanAutonomy\System\DTOs\GovernedCapabilityCommand;
use InvalidArgumentException;

final class InteractionCommandBusLiveBridge implements CommandBusBridgeContract
{
    public function __construct(private readonly object $interaction, private readonly HostContextBridgeContract $host) {}
    public function dispatch(object $command,array $authorityContext):mixed
    {
        if(!$command instanceof GovernedCapabilityCommand) throw new InvalidArgumentException('COMMAND_MUST_BE_GOVERNED_CAPABILITY_COMMAND');
        $payload=$command->payload; unset($payload['company_id'],$payload['tenant_id'],$payload['tenant_company_id'],$payload['tenantId'],$payload['user_id'],$payload['actor_id'],$payload['_delegated_authority']);
        $client=(array)($payload['_context']??[]); unset($client['company_id'],$client['tenant_id'],$client['tenant_company_id'],$client['tenantId'],$client['user_id'],$client['actor_id'],$client['roles'],$client['delegated_scopes'],$client['approval_evidence'],$client['autonomy_workflow_key']);
        $correlation=$command->correlationId?:trim((string)($authorityContext['correlation_id']??'')); if($correlation==='')$correlation=bin2hex(random_bytes(16));
        $idempotency=$command->idempotencyKey?:trim((string)($authorityContext['idempotency_key']??'')); if($idempotency==='')$idempotency=$correlation;
        $delegated=in_array((string)($authorityContext['autonomy_level']??''),['auto','predictive'],true);
        $payload['_context']=array_replace($client,['company_id'=>(string)$this->host->companyId(),'user_id'=>(string)$this->host->userId(),'actor_id'=>(string)$this->host->userId(),'actor_type'=>$delegated?'system':'human','roles'=>$delegated?[]:array_values(array_filter((array)($authorityContext['roles']??[]),'is_string')),'delegated_scopes'=>$delegated?[]:array_values(array_filter((array)($authorityContext['scopes']??[]),'is_string')),'source_surface'=>'titan_autonomy','correlation_id'=>$correlation,'idempotency_key'=>$idempotency,'interaction_id'=>$command->interactionId,'session_id'=>$command->sessionId,'privacy_class'=>'tenant_private','autonomy_workflow_key'=>(string)($authorityContext['workflow_key']??'')]);
        if(!empty($authorityContext['approval_evidence'])&&is_array($authorityContext['approval_evidence']))$payload['_approval']=$authorityContext['approval_evidence']; elseif(!$command->trustedInteractionMapped)unset($payload['_approval']);
        if(!empty($authorityContext['delegated_authority'])&&is_array($authorityContext['delegated_authority']))$payload['_delegated_authority']=$authorityContext['delegated_authority']; else unset($payload['_delegated_authority']);
        if (!method_exists($this->interaction, 'dispatch')) throw new \RuntimeException('TITAN_APPS_INTERACTION_SERVICE_INVALID');
        return $this->interaction->dispatch($command->capability,$payload);
    }
}
