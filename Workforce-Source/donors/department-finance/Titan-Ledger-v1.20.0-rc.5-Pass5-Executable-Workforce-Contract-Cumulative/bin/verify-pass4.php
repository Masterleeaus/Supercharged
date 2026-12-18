<?php

declare(strict_types=1);

$root = dirname(__DIR__);
$commands = [
    'php ' . escapeshellarg($root . '/tests/BookkeepingGstCalculatorRegression.php'),
    'php ' . escapeshellarg($root . '/tests/Pass1SourceContractTest.php'),
    'php ' . escapeshellarg($root . '/tests/ChartOfAccountCatalogTest.php'),
    'php ' . escapeshellarg($root . '/tests/Pass2SourceContractTest.php'),
    'php ' . escapeshellarg($root . '/tests/JournalEntryValidatorTest.php'),
    'php ' . escapeshellarg($root . '/tests/Pass3SourceContractTest.php'),
    'php ' . escapeshellarg($root . '/tests/AccountingPeriodPolicyTest.php'),
    'php ' . escapeshellarg($root . '/tests/FinancialYearCalendarTest.php'),
    'php ' . escapeshellarg($root . '/tests/Pass4SourceContractTest.php'),
    'php ' . escapeshellarg($root . '/bin/verify-integrity.php'),
];
foreach ($commands as $command) {
    passthru($command, $code);
    if ($code !== 0) exit($code);
}
echo "PASS Titan Ledger Pass 4 verification\n";
