<?php

declare(strict_types=1);

$root = dirname(__DIR__, 2);
$gateway = (string) file_get_contents($root . '/System/Zero/Context/Services/ZeroBusinessContextGateway.php');
if (!str_contains($gateway, "'titan-nexus'")) {
    fwrite(STDERR, "Zero business context must classify the canonical titan-nexus provider as the nexus business domain.\n");
    exit(1);
}
$preflight = (string) file_get_contents($root . '/System/Zero/Governance/Services/ZeroExecutionPreflight.php');
if (!str_contains($preflight, 'authority_checked') || !str_contains($preflight, 'preflight_grants_authority')) {
    fwrite(STDERR, "Zero execution preflight must remain authority-aware and authority-neutral.\n");
    exit(1);
}
echo "PASS zero_nexus_intelligence_contract_test\n";
