<?php

declare(strict_types=1);
$root=dirname(__DIR__);
$commands=[
 'php '.escapeshellarg($root.'/bin/verify-pass13.php'),
 'php '.escapeshellarg($root.'/tests/FinancialStatementCalculatorTest.php'),
 'php '.escapeshellarg($root.'/tests/RetainedEarningsRollForwardTest.php'),
 'php '.escapeshellarg($root.'/tests/ComparativePeriodResolverTest.php'),
 'php '.escapeshellarg($root.'/tests/FinancialReportSnapshotPolicyTest.php'),
 'php '.escapeshellarg($root.'/tests/LedgerCommandDefinitionRegistryTest.php'),
 'php '.escapeshellarg($root.'/tests/LedgerFinancialEventCatalogTest.php'),
 'php '.escapeshellarg($root.'/tests/Pass14SourceContractTest.php'),
 'php '.escapeshellarg($root.'/tests/TitanLedgerNavigationTest.php'),
 'php '.escapeshellarg($root.'/bin/verify-extraction.php'),
 'php '.escapeshellarg($root.'/bin/verify-integrity.php'),
];
foreach($commands as $command){passthru($command,$code);if($code!==0)exit($code);}echo "PASS Titan Ledger Pass 14 verification\n";
