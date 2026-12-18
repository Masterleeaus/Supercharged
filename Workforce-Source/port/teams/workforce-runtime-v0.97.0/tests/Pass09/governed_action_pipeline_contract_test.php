<?php
declare(strict_types=1);
$root=dirname(__DIR__,2);
$registry=json_decode((string)file_get_contents($root.'/resources/workforce/control-plane-integration-registry.json'),true,512,JSON_THROW_ON_ERROR);
$pipe=(array)($registry['governed_action_pipeline']??[]);
if(($registry['canonical_company_boundary']??null)!=='company_id'||($pipe['authority_boundary']??null)!=='company_id')throw new RuntimeException('company_id must be sole canonical boundary');
$expected=['actor','company_id','capability','permission','entitlement','risk','assurance','autonomy','governance','approval','cost','privacy','execution','receipt','audit_rewind_signal'];
if(($pipe['ordered_stages']??[])!==$expected)throw new RuntimeException('governed action stage order drifted');
if((($pipe['rules']['provider_may_self_authorize']??true)!==false)||(($pipe['rules']['workforce_may_self_authorize']??true)!==false))throw new RuntimeException('self authorization must be prohibited');
$guard=(string)file_get_contents($root.'/System/Services/WorkforceAdversarialExecutionGuard.php');
foreach(['tenant_id','tenant_company_id','bypass_permission','bypass_entitlement','bypass_privacy','bypass_risk','bypass_autonomy'] as $needle){if(!str_contains($guard,$needle))throw new RuntimeException('guard missing '.$needle);}
$zero=(string)file_get_contents($root.'/System/Services/TitanZeroAuthorityGuard.php');
foreach(['bypass_permission','bypass_entitlement','bypass_cost_sovereignty','bypass_privacy'] as $needle){if(!str_contains($zero,$needle))throw new RuntimeException('Titan Zero guard missing '.$needle);}
echo "PASS workforce governed action pipeline contract\n";
