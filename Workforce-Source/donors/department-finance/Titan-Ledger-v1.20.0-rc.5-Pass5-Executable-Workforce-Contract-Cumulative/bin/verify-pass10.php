<?php

declare(strict_types=1);
$root=dirname(__DIR__);
$commands=[
 'php '.escapeshellarg($root.'/bin/verify-pass9.php'),
 'php '.escapeshellarg($root.'/tests/ReceivableBalanceCalculatorTest.php'),
 'php '.escapeshellarg($root.'/tests/ReceivableAgingPolicyTest.php'),
 'php '.escapeshellarg($root.'/tests/ReceivableCollectionPolicyTest.php'),
 'php '.escapeshellarg($root.'/tests/CrmInvoiceFactTest.php'),
 'php '.escapeshellarg($root.'/tests/LedgerCommandDefinitionRegistryTest.php'),
 'php '.escapeshellarg($root.'/tests/LedgerFinancialEventCatalogTest.php'),
 'php '.escapeshellarg($root.'/tests/Pass10SourceContractTest.php'),
 'php '.escapeshellarg($root.'/tests/TitanLedgerNavigationTest.php'),
 'php '.escapeshellarg($root.'/bin/verify-extraction.php'),
 'php '.escapeshellarg($root.'/bin/verify-integrity.php'),
];
foreach($commands as $command){passthru($command,$code);if($code!==0)exit($code);}echo "PASS Titan Ledger Pass 10 verification\n";
