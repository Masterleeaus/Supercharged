<?php
$root=dirname(__DIR__,2);
$files=[
 $root.'/System/Infrastructure/InteractionEngineLiveBridge.php',
 $root.'/System/Infrastructure/InteractionCommandBusLiveBridge.php',
 $root.'/System/TitanAutonomyServiceProvider.php',
];
foreach($files as $f){$s=file_get_contents($f); foreach([
 'InteractionEngine\\System\\Capabilities\\CapabilityRouter',
 'InteractionEngine\\System\\Capabilities\\CapabilityExecutionContext',
 'InteractionEngine\\System\\Wizard\\',
 'InteractionEngine\\System\\Command\\CommandBus',
] as $bad){if(str_contains($s,$bad)){fwrite(STDERR,"private Interaction Engine import remains: $bad in $f\n"); exit(1);}}}
$provider=file_get_contents($root.'/System/TitanAutonomyServiceProvider.php');
if(!str_contains($provider,"'titan.apps.interaction'")){fwrite(STDERR,"stable Titan Apps interaction service key not used\n"); exit(1);} 
echo "PASS titan apps public contract boundary\n";
