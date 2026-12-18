<?php

declare(strict_types=1);
$root=dirname(__DIR__);$errors=[];
$installer=json_decode((string)file_get_contents($root.'/extension.json'),true,512,JSON_THROW_ON_ERROR);
$sidecar=json_decode((string)file_get_contents($root.'/extension.manifest.json'),true,512,JSON_THROW_ON_ERROR);
foreach(['name','type','description','support_telegram'] as $field){if(!array_key_exists($field,$installer))$errors[]="Installer 1.7.6 legacy field {$field}";}
if(($installer['name']??null)!=='Titan Governance')$errors[]='Installer 1.7.6 name';
if(($installer['type']??null)!=='extension')$errors[]='Installer 1.7.6 type';
if(!is_string($installer['support_telegram']??null))$errors[]='Installer 1.7.6 support_telegram';
if(($installer['schema']??null)!=='titan-extension-v1')$errors[]='installer schema';
foreach(['slug'=>'key','version'=>'version','folder'=>'folder','provider'=>'provider'] as $a=>$b)if(($installer[$a]??null)!==($sidecar[$b]??null))$errors[]="identity {$a}/{$b}";
if(($sidecar['schema_version']??null)!=='2.2')$errors[]='sidecar schema';
if(($sidecar['version']??null)!=='1.0.0-rc.2')$errors[]='1.0.0-rc.2 release version';
if(($sidecar['architecture']['profile']??null)!=='governance-engine')$errors[]='profile';
if(($sidecar['governance']['governance_may_raise_earned_authority']??null)!==false)$errors[]='authority upper-bound rule';
if(($sidecar['governance']['workforce_may_raise_authority']??null)!==false)$errors[]='workforce authority rule';
if(($sidecar['governance']['effective_authority_source']??null)!=='titan-autonomy')$errors[]='autonomy authority owner';
if(($sidecar['authority']['cross_domain_write_policy']??null)!=='command-bus-only')$errors[]='cross-domain write policy';
foreach(['governance.trust-map.read','governance.signal-heatmap.read','governance.escalation.queue.read','governance.escalation.approve','governance.decision-timeline.read','governance.rewind-theater.read','governance.control-centre.read','governance.workforce-oversight.read','governance.human-oversight.read'] as $cap)if(!in_array($cap,$sidecar['capabilities']??[],true))$errors[]="missing {$cap}";
foreach([
 '/System/ControlCentre/GovernanceControlCentre.php','/System/DecisionIntelligence/GovernanceDecisionIntelligence.php','/System/Host/TitanInstallerManifestContract.php','/System/Host/TitanFreshInstallPreflight.php','/System/Host/TitanExistingInstallUpgradePreflight.php','/System/Host/TitanProviderBootPreflight.php','/System/Host/TitanExactHostCertification.php',
 '/tools/fresh_install_preflight.php','/tools/existing_install_upgrade_preflight.php','/tools/provider_boot_preflight.php','/tools/exact_host_certification.php',
 '/release/ROUTE-INVENTORY.json','/release/MENU-INVENTORY.json','/release/PERMISSION-INVENTORY.json','/release/CAPABILITY-INVENTORY.json','/release/DEPENDENCY-READINESS.json','/release/MIGRATION-INVENTORY.json','/release/PERFORMANCE-BOUNDS.json','/release/TRACE-CONSISTENCY.json','/release/HOST-CERTIFICATION-CHECKLIST.md','/release/OPERATOR-RUNBOOK.md','/PASS8-FINAL-CONVERGENCE-REPORT.md'
] as $f)if(!is_file($root.$f))$errors[]="missing {$f}";
if(count(glob($root.'/database/migrations/*.php')?:[])!==4)$errors[]='Pass 8 migration freeze';
$migration004=(string)file_get_contents($root.'/database/migrations/2026_08_20_000004_add_governed_action_metadata.php');
if(str_contains($migration004,"authoritative_receipt_ref', 191)->nullable()->index()"))$errors[]='unsafe MySQL implicit authoritative receipt index';
if(!str_contains($migration004,'tgov_policy_auth_receipt_idx'))$errors[]='missing H2 safe MySQL index';
if(!str_contains($migration004,"Schema::hasIndex('titan_governance_policy_decisions',['authoritative_receipt_ref'])"))$errors[]='migration 000004 restartability';
if(!is_file($root.'/HOTFIX-H2-INSTALLER-1.7.6-MYSQL-MIGRATION-RESTARTABILITY.md'))$errors[]='missing H2 report';
if(!is_file($root.'/HOTFIX-H3-INSTALLER-1.7.6-MENU-NAVIGATION.md'))$errors[]='missing H3 menu report';
if(!is_file($root.'/System/Host/GovernanceMenuRegistrar.php'))$errors[]='missing GovernanceMenuRegistrar';
$provider=(string)file_get_contents($root.'/System/TitanGovernanceServiceProvider.php');
if(!str_contains($provider,'try { $this->registerNavigation(); } catch (Throwable)'))$errors[]='navigation not synchronous at provider boot';
if(str_contains($provider,'$this->app->booted(fn () => $this->registerNavigation())'))$errors[]='deferred navigation callback remains';
$registrar=(string)file_get_contents($root.'/System/Host/GovernanceMenuRegistrar.php');
foreach(['Overview','Control Centre','Escalations','Signal Heatmap','Operational Pressure','Circuit Breakers','Workforce Oversight'] as $label)if(!str_contains($registrar,$label))$errors[]="missing menu {$label}";
foreach(['/resources/views/control-centre.blade.php','/resources/views/read-plane.blade.php','/resources/views/escalations.blade.php'] as $f)if(!is_file($root.$f))$errors[]="missing browser menu view {$f}";
if($errors){fwrite(STDERR,'FAIL: '.implode(', ',$errors).PHP_EOL);exit(1);}echo "PASS: Titan Governance v1.0.0-rc.2 Pass 8 H3 + Installer 1.7.6 menu navigation contract\n";
