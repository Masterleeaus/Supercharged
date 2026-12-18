<?php

declare(strict_types=1);
$root=dirname(__DIR__);
$commands=[
 'php '.escapeshellarg($root.'/bin/verify-pass15.php'),
 'php '.escapeshellarg($root.'/tests/ProductionTriggerCatalogTest.php'),
 'php '.escapeshellarg($root.'/tests/RollbackRetentionContractTest.php'),
 'php '.escapeshellarg($root.'/tests/GatewayAvailabilityHardeningTest.php'),
 'php '.escapeshellarg($root.'/tests/ProductionCrossModuleAuditTest.php'),
 'php '.escapeshellarg($root.'/tests/ProductionCertificationSourceContractTest.php'),
 'php '.escapeshellarg($root.'/tests/TitanLedgerNavigationTest.php'),
 'php '.escapeshellarg($root.'/bin/verify-extraction.php'),
 'php '.escapeshellarg($root.'/bin/verify-integrity.php'),
];
foreach($commands as $command){passthru($command,$code);if($code!==0)exit($code);}
echo "PASS Titan Ledger new-plan Step 1 production-hardening verification\n";
