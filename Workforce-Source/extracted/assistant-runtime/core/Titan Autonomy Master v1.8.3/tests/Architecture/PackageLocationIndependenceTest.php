<?php
$root = dirname(__DIR__, 2);
$files = [
    $root . '/System/Infrastructure/InteractionEngineLiveBridge.php',
    $root . '/System/Infrastructure/InteractionCommandBusLiveBridge.php',
    $root . '/System/TitanAutonomyServiceProvider.php',
];
foreach ($files as $file) {
    $text = file_get_contents($file);
    if (str_contains($text, 'App\\Extensions\\InteractionEngine\\')) {
        fwrite(STDERR, basename($file) . " compile-time couples Autonomy to Interaction Engine package namespace\n");
        exit(1);
    }
}
$provider = file_get_contents($root . '/System/TitanAutonomyServiceProvider.php');
if (!str_contains($provider, "'titan.apps.interaction'")) {
    fwrite(STDERR, "Autonomy does not resolve stable titan.apps.interaction service key\n");
    exit(1);
}
$bridge = file_get_contents($root . '/System/Infrastructure/InteractionCommandBusLiveBridge.php');
if (preg_match("/['\"]tenant_(?:id|company_id)['\"]\\s*=>/", $bridge)) {
    fwrite(STDERR, "Autonomy command bridge synthesizes a legacy tenant authority field\n");
    exit(1);
}
echo "PASS Autonomy package independence and company_id-only boundary\n";
