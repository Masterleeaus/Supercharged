<?php
declare(strict_types=1);$root=dirname(__DIR__);
foreach(['System/Zero/Intent/Services/ZeroEntityParameterBindingService.php'] as $r) require_once $root.'/'.$r;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Services\ZeroEntityParameterBindingService;
$fail=static function(string $m):never{fwrite(STDERR,"FAIL: $m\n");exit(1);};
$s=new ZeroEntityParameterBindingService();
$r=$s->bind('Quote Mrs Smith the usual rate and find someone available next Thursday',[
 'customer'=>[['ref'=>'crm.customer:47','label'=>'Mrs Smith','customer_id'=>47]],
 'historical_rate'=>[['customer_ref'=>'crm.customer:47','service'=>'house_clean','amount'=>320,'currency'=>'AUD']],
 'availability'=>[['date'=>'2026-08-27','worker_ref'=>'people.worker:12','label'=>'Sarah']]
], new DateTimeImmutable('2026-08-25'));
if(($r['entities']['customer']['ref']??null)!=='crm.customer:47')$fail('customer not linked');
if(($r['parameters']['rate']['amount']??null)!==320)$fail('usual rate not bound');
if(($r['parameters']['date']??null)!=='2026-08-27')$fail('relative date not resolved');
if(($r['parameters']['available_workers'][0]['ref']??null)!=='people.worker:12')$fail('availability not linked');
if(($r['invented_values']??true)!==false)$fail('binder must not invent consequential values');
$amb=$s->bind('Quote Mrs Smith', ['customer'=>[['ref'=>'crm.customer:1','label'=>'Mrs Smith'],['ref'=>'crm.customer:2','label'=>'Mrs Smith']]], new DateTimeImmutable('2026-08-25'));
if(($amb['requires_clarification']??false)!==true)$fail('ambiguous customer must clarify');
if(count($amb['ambiguities']['customer']??[])!==2)$fail('customer candidates lost');
$missing=$s->bind('Quote Alex the usual rate',[],new DateTimeImmutable('2026-08-25'));
if(($missing['parameters']['rate']??null)!==null)$fail('missing rate invented');
echo "PASS: Zero Entity Parameter Pass 8\n";