<?php
declare(strict_types=1);
$root=dirname(__DIR__); require_once $root.'/System/Zero/AI/Services/ZeroAdaptiveAiRouter.php';
use App\Extensions\TitanAIWorkforce\System\Zero\AI\Services\ZeroAdaptiveAiRouter;
$f=0;$check=function(bool $v,string $m)use(&$f){if(!$v){$f++;fwrite(STDERR,"FAIL $m\n");}};
$public=new class { public array $calls=[]; public function select(array $request,array $available):array{$this->calls[]=[$request,$available];return ['schema'=>'titan.apps.intelligence-route.v1','company_id'=>(string)$request['company_id'],'route'=>'device_ai','grants_authority'=>false,'executes_mutations'=>false];}};
$r=new ZeroAdaptiveAiRouter($public); $out=$r->route(['company_id'=>'7','task'=>'entity_extraction'],['device_ai'=>true]);
$check(($out['route']??null)==='device_ai','delegates to canonical router');
$check(($out['company_id']??null)==='7','company_id preserved');
$check(count($public->calls)===1,'canonical router called once');
try{$r->route(['tenant_id'=>'7','task'=>'entity_extraction'],['device_ai'=>true]);$f++;fwrite(STDERR,"FAIL tenant_id-only request accepted\n");}catch(InvalidArgumentException $e){}
if($f)exit(1);echo "PASS workforce delegates intelligence routing\n";
