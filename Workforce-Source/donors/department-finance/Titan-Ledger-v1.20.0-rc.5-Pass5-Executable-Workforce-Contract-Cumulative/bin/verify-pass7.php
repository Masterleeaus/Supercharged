<?php

declare(strict_types=1);
$root=dirname(__DIR__);
$commands=[
 'php '.escapeshellarg($root.'/bin/verify-pass6.php'),
 'php '.escapeshellarg($root.'/tests/LedgerGovernanceEvidenceTest.php'),
 'php '.escapeshellarg($root.'/tests/LedgerGovernanceEvidenceServiceTest.php'),
 'php '.escapeshellarg($root.'/tests/LedgerRewindProjectorTest.php'),
 'php '.escapeshellarg($root.'/tests/Pass7SourceContractTest.php'),
 'php '.escapeshellarg($root.'/tests/TitanLedgerNavigationTest.php'),
 'php '.escapeshellarg($root.'/bin/verify-extraction.php'),
 'php '.escapeshellarg($root.'/bin/verify-integrity.php'),
];
foreach($commands as $command){passthru($command,$code);if($code!==0)exit($code);} echo "PASS Titan Ledger Pass 7 verification\n";
