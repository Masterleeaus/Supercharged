<?php

declare(strict_types=1);
$root=dirname(__DIR__);
$commands=[
 ['php',$root.'/bin/verify-step4.php'],
 ['php',$root.'/tests/Installer176ManifestContractTest.php'],
 ['php',$root.'/tests/BankStatementFactTest.php'],
 ['php',$root.'/tests/AdvancedReconciliationMatcherTest.php'],
 ['php',$root.'/tests/BankStatementDuplicatePolicyTest.php'],
 ['php',$root.'/tests/ReconciliationAdjustmentJournalMapperTest.php'],
 ['php',$root.'/tests/Step5AdvancedReconciliationSourceContractTest.php'],
 ['php',$root.'/tests/ProductionTriggerCatalogTest.php'],
 ['php',$root.'/tests/RollbackRetentionContractTest.php'],
 ['php',$root.'/tests/ProductionCrossModuleAuditTest.php'],
 ['php',$root.'/tests/LedgerCommandDefinitionRegistryTest.php'],
 ['php',$root.'/tests/LedgerFinancialEventCatalogTest.php'],
 ['php',$root.'/tests/TitanLedgerNavigationTest.php'],
 ['php',$root.'/bin/verify-extraction.php'],
 ['php',$root.'/bin/verify-integrity.php'],
];
foreach($commands as $command){$escaped=implode(' ',array_map('escapeshellarg',$command));passthru($escaped,$exitCode);if($exitCode!==0){fwrite(STDERR,"FAIL Step 5 verifier: {$escaped}\n");exit($exitCode);}}
echo "PASS Titan Ledger new-plan Step 5/12 — Advanced Reconciliation Automation\n";
