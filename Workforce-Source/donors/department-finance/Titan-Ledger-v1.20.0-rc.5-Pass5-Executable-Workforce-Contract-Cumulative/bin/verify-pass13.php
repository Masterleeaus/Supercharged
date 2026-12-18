<?php

declare(strict_types=1);
$root=dirname(__DIR__);
$commands=[
 'php '.escapeshellarg($root.'/bin/verify-pass12.php'),
 'php '.escapeshellarg($root.'/tests/AustralianGstTreatmentCatalogTest.php'),
 'php '.escapeshellarg($root.'/tests/GstBasCalculatorTest.php'),
 'php '.escapeshellarg($root.'/tests/GstSnapshotPolicyTest.php'),
 'php '.escapeshellarg($root.'/tests/LedgerCommandDefinitionRegistryTest.php'),
 'php '.escapeshellarg($root.'/tests/LedgerFinancialEventCatalogTest.php'),
 'php '.escapeshellarg($root.'/tests/Pass13SourceContractTest.php'),
 'php '.escapeshellarg($root.'/tests/TitanLedgerNavigationTest.php'),
 'php '.escapeshellarg($root.'/bin/verify-extraction.php'),
 'php '.escapeshellarg($root.'/bin/verify-integrity.php'),
];
foreach($commands as $command){passthru($command,$code);if($code!==0)exit($code);}echo "PASS Titan Ledger Pass 13 verification\n";
