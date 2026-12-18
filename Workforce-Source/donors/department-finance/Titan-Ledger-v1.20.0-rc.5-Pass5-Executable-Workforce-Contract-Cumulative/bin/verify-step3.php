<?php

declare(strict_types=1);
$root=dirname(__DIR__);
$commands=[
 ['php',$root.'/bin/verify-step2.php'],
 ['php',$root.'/tests/Installer176ManifestContractTest.php'],
 ['php',$root.'/tests/AdvancedGstAdjustmentCalculatorTest.php'],
 ['php',$root.'/tests/GstAdjustmentPolicyTest.php'],
 ['php',$root.'/tests/Step3AdvancedGstSourceContractTest.php'],
 ['php',$root.'/tests/ProductionTriggerCatalogTest.php'],
 ['php',$root.'/tests/LedgerCommandDefinitionRegistryTest.php'],
 ['php',$root.'/tests/LedgerFinancialEventCatalogTest.php'],
 ['php',$root.'/tests/TitanLedgerNavigationTest.php'],
 ['php',$root.'/bin/verify-extraction.php'],
 ['php',$root.'/bin/verify-integrity.php'],
];
foreach($commands as $command){$escaped=implode(' ',array_map('escapeshellarg',$command));passthru($escaped,$exitCode);if($exitCode!==0){fwrite(STDERR,"FAIL Step 3 verifier: {$escaped}\n");exit($exitCode);}}
echo "PASS Titan Ledger new-plan Step 3/12 — Advanced GST, BAS & Tax Adjustments + Installer 1.7.6 manifest compatibility\n";
