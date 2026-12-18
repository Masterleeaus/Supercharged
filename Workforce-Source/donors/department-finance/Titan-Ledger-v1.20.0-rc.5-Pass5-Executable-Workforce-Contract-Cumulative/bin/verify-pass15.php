<?php

declare(strict_types=1);
$root=dirname(__DIR__);
$commands=[
 'php '.escapeshellarg($root.'/bin/verify-pass14.php'),
 'php '.escapeshellarg($root.'/tests/CashflowForecastCalculatorTest.php'),
 'php '.escapeshellarg($root.'/tests/ProfitabilityCalculatorTest.php'),
 'php '.escapeshellarg($root.'/tests/ForecastVarianceCalculatorTest.php'),
 'php '.escapeshellarg($root.'/tests/ForecastSnapshotPolicyTest.php'),
 'php '.escapeshellarg($root.'/tests/ForecastAuthorityIsolationTest.php'),
 'php '.escapeshellarg($root.'/tests/LedgerCommandDefinitionRegistryTest.php'),
 'php '.escapeshellarg($root.'/tests/LedgerFinancialEventCatalogTest.php'),
 'php '.escapeshellarg($root.'/tests/Pass15SourceContractTest.php'),
 'php '.escapeshellarg($root.'/tests/TitanLedgerNavigationTest.php'),
 'php '.escapeshellarg($root.'/bin/verify-extraction.php'),
 'php '.escapeshellarg($root.'/bin/verify-integrity.php'),
];
foreach($commands as $command){passthru($command,$code);if($code!==0)exit($code);}echo "PASS Titan Ledger Pass 15 verification
";
