<?php
declare(strict_types=1);$root=dirname(__DIR__,2);$fail=static function(string $m):never{fwrite(STDERR,"FAIL: $m\n");exit(1);};
$f=$root.'/System/Zero/Intent/Services/ZeroMultiIntentDecompositionService.php';if(!is_file($f))$fail('decomposer missing');$s=file_get_contents($f);foreach(['resolve_customer','determine_usual_rate','create_quote','find_availability','schedule_job','quote_accepted'] as $n)if(!str_contains($s,$n))$fail('missing '.$n);
$r=file_get_contents($root.'/System/Zero/Intent/Services/ZeroIntentResolutionService.php');if(!str_contains($r,'ZeroMultiIntentDecompositionService'))$fail('resolver bridge missing');
$p=file_get_contents($root.'/System/TitanAIWorkforceServiceProvider.php');if(!str_contains($p,"'titan.zero.multi-intent'"))$fail('container binding missing');
echo "PASS: Zero Multi Intent Pass 7 architecture contract\n";