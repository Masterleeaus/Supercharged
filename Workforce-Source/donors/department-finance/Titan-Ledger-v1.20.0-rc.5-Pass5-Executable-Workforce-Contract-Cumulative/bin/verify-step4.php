<?php

declare(strict_types=1);
$root=dirname(__DIR__);
$commands=[
 ['php',$root.'/bin/verify-step3.php'],
 ['php',$root.'/tests/Installer176ManifestContractTest.php'],
 ['php',$root.'/tests/MultiAccountBankingFactTest.php'],
 ['php',$root.'/tests/MultiAccountBankingJournalMapperTest.php'],
 ['php',$root.'/tests/ClearingBalancePolicyTest.php'],
 ['php',$root.'/tests/TitanPaySettlementFactTest.php'],
 ['php',$root.'/tests/Step4MultiAccountBankingSourceContractTest.php'],
 ['php',$root.'/tests/ProductionTriggerCatalogTest.php'],
 ['php',$root.'/tests/RollbackRetentionContractTest.php'],
 ['php',$root.'/tests/ProductionCrossModuleAuditTest.php'],
 ['php',$root.'/tests/LedgerCommandDefinitionRegistryTest.php'],
 ['php',$root.'/tests/LedgerFinancialEventCatalogTest.php'],
 ['php',$root.'/tests/TitanLedgerNavigationTest.php'],
 ['php',$root.'/bin/verify-extraction.php'],
 ['php',$root.'/bin/verify-integrity.php'],
];
foreach($commands as $command){$escaped=implode(' ',array_map('escapeshellarg',$command));passthru($escaped,$exitCode);if($exitCode!==0){fwrite(STDERR,"FAIL Step 4 verifier: {$escaped}\n");exit($exitCode);}}
echo "PASS Titan Ledger new-plan Step 4/12 — Multi-Bank, Credit Card & Clearing Accounts\n";
