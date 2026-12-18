<?php

declare(strict_types=1);

$root = dirname(__DIR__);
$commands = [
    ['php', $root . '/bin/verify-step1.php'],
    ['php', $root . '/tests/YearEndCloseCalculatorTest.php'],
    ['php', $root . '/tests/FinancialYearCloseChecklistTest.php'],
    ['php', $root . '/tests/FiscalCloseReportingContinuityTest.php'],
    ['php', $root . '/tests/Step2FiscalYearCloseSourceContractTest.php'],
    ['php', $root . '/tests/ProductionTriggerCatalogTest.php'],
    ['php', $root . '/tests/LedgerCommandDefinitionRegistryTest.php'],
    ['php', $root . '/tests/LedgerFinancialEventCatalogTest.php'],
    ['php', $root . '/tests/TitanLedgerNavigationTest.php'],
    ['php', $root . '/bin/verify-extraction.php'],
    ['php', $root . '/bin/verify-integrity.php'],
];

foreach ($commands as $command) {
    $escaped = implode(' ', array_map('escapeshellarg', $command));
    passthru($escaped, $exitCode);
    if ($exitCode !== 0) {
        fwrite(STDERR, "FAIL Step 2 verifier: {$escaped}\n");
        exit($exitCode);
    }
}

echo "PASS Titan Ledger new-plan Step 2/12 — Fiscal Year Close & Retained Earnings Automation\n";
