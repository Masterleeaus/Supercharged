<?php

declare(strict_types=1);

$root = dirname(__DIR__);
$commands = [
    'php ' . escapeshellarg($root . '/bin/verify-pass5.php'),
    'php ' . escapeshellarg($root . '/tests/LedgerFinancialEventCatalogTest.php'),
    'php ' . escapeshellarg($root . '/tests/LedgerSignalEnvelopeTest.php'),
    'php ' . escapeshellarg($root . '/tests/Pass6SourceContractTest.php'),
    'php ' . escapeshellarg($root . '/tests/TitanLedgerNavigationTest.php'),
    'php ' . escapeshellarg($root . '/bin/verify-extraction.php'),
    'php ' . escapeshellarg($root . '/bin/verify-integrity.php'),
];
foreach ($commands as $command) {
    passthru($command, $code);
    if ($code !== 0) exit($code);
}
echo "PASS Titan Ledger Pass 6 verification\n";
