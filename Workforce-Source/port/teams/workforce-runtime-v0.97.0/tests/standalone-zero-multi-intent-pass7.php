<?php
declare(strict_types=1);
$root=dirname(__DIR__);
foreach(['System/Zero/Intent/Enums/ZeroIntentConfidenceBand.php','System/Zero/Intent/ValueObjects/ZeroIntentNode.php','System/Zero/Intent/ValueObjects/ZeroIntentGraph.php','System/Zero/Intent/Services/ZeroMultiIntentDecompositionService.php'] as $r) require_once $root.'/'.$r;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Services\ZeroMultiIntentDecompositionService;
$fail=static function(string $m):never{fwrite(STDERR,"FAIL: $m\n");exit(1);};
$s=new ZeroMultiIntentDecompositionService();
$g=$s->decompose('Quote Mrs Smith the usual rate, find someone Thursday, and book it if she accepts','trace-7')->toArray();
$intents=array_column($g['nodes'],'intent');
foreach(['resolve_customer','determine_usual_rate','create_quote','find_availability','schedule_job'] as $i) if(!in_array($i,$intents,true))$fail('missing '.$i);
$by=[];foreach($g['nodes'] as $n)$by[$n['intent']]=$n;
if(!in_array($by['create_quote']['node_id'],$by['schedule_job']['depends_on'],true))$fail('schedule must depend on quote');
if(($by['schedule_job']['condition']['event']??null)!=='quote_accepted')$fail('conditional acceptance missing');
$single=$s->decompose('Create a quote for Mrs Smith','trace-single')->toArray(); if(($single['node_count']??0)<1)$fail('single intent lost');
echo "PASS: Zero Multi Intent Pass 7\n";
