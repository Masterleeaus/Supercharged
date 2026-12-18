<?php

declare(strict_types=1);

function fail_manifest_owned(string $message): never { fwrite(STDERR, "FAIL: {$message}\n"); exit(1); }
function ok_manifest_owned(bool $condition, string $message): void { if (! $condition) fail_manifest_owned($message); }

$root = dirname(__DIR__, 2);

ok_manifest_owned(is_file($root . '/System/Support/WorkforceManifestRegistry.php'), 'central WorkforceManifestRegistry missing');
ok_manifest_owned(is_file($root . '/System/Support/WorkforceManifestValidator.php'), 'central WorkforceManifestValidator missing');
ok_manifest_owned(! is_file($root . '/resources/workforce/role-definitions.json'), 'AI Workforce must not ship domain role definitions');
ok_manifest_owned(! is_file($root . '/resources/workforce/division-definitions.json'), 'AI Workforce must not ship domain division definitions');
ok_manifest_owned(! is_file($root . '/resources/workforce/proactive-responsibilities.json'), 'AI Workforce must not ship domain proactive responsibility definitions');

$provider = (string) file_get_contents($root . '/System/TitanAIWorkforceServiceProvider.php');
ok_manifest_owned(str_contains($provider, "'titan.workforce.manifests'"), 'manifest registry container binding missing');
ok_manifest_owned(str_contains($provider, "'titan-workforce.manifests'"), 'extension contribution registry alias missing');
ok_manifest_owned(str_contains($provider, 'WorkforceManifestRegistry::class'), 'provider must bind central manifest registry');

$registry = (string) file_get_contents($root . '/System/Support/WorkforceRoleRegistry.php');
ok_manifest_owned(str_contains($registry, 'WorkforceManifestRegistry'), 'role registry must aggregate extension-owned manifests');
ok_manifest_owned(! str_contains($registry, 'role-definitions.json'), 'role registry must not read a bundled role catalogue');

$bootstrap = (string) file_get_contents($root . '/System/Services/WorkforceBootstrapService.php');
ok_manifest_owned(! str_contains($bootstrap, 'WorkforceMember::query()->firstOrCreate'), 'bootstrap must not install/seed workforce members');
ok_manifest_owned(str_contains($bootstrap, 'WorkforceManifestRegistry'), 'bootstrap divisions must derive from contributed manifests');

$core = (string) file_get_contents($root . '/System/Support/CoreWorkforceCatalog.php');
ok_manifest_owned(! str_contains($core, 'customer-action-worker'), 'central Workforce must not ship generic domain Action Workers');
ok_manifest_owned(! str_contains($core, 'finance-action-worker'), 'central Workforce must not ship finance Action Workers');


$controller = (string) file_get_contents($root . '/System/Http/Controllers/WorkforceController.php');
$lifecycle = (string) file_get_contents($root . '/System/Services/WorkforceMemberLifecycleService.php');
ok_manifest_owned(str_contains($controller, 'activateFromDefinition'), 'Employee Builder must delegate activation to the manifest-governed lifecycle service');
ok_manifest_owned(str_contains($lifecycle, "definition['capabilities']"), 'staff activation must consume capabilities from the source extension definition');
ok_manifest_owned(str_contains($lifecycle, 'autonomy_profile.starting_level'), 'staff activation must honour extension role starting autonomy rather than elevate it');
ok_manifest_owned(str_contains($lifecycle, "'owner_extension'"), 'instantiated staff must retain owning-extension provenance');
ok_manifest_owned(str_contains($lifecycle, "'tool_access'"), 'instantiated staff must retain contributed tool-access provenance');

$manifest = json_decode((string) file_get_contents($root . '/extension.manifest.json'), true, flags: JSON_THROW_ON_ERROR);
ok_manifest_owned(in_array('titan-workforce.manifest-registry', $manifest['capabilities'] ?? [], true), 'manifest-registry capability missing');
ok_manifest_owned(($manifest['schema_version'] ?? null) === '2.2', 'central sidecar must use Manifest 2.2');
ok_manifest_owned(($manifest['workforce']['source_of_truth'] ?? null) === 'central-runtime', 'central runtime source-of-truth declaration missing');
ok_manifest_owned(in_array('workforce-role-definitions', $manifest['authority']['must_not_own'] ?? [], true), 'manifest must preserve extension-owned role definitions');

$plan = (string) file_get_contents($root . '/docs/AI-WORKFORCE-BUILD-PLAN.md');
ok_manifest_owned(str_contains($plan, 'Extension-owned workforce manifests'), 'build plan must document extension-owned workforce source of truth');
ok_manifest_owned(str_contains($plan, '111-role reference catalogue'), 'build plan must retain prior full role coverage as reference, not installed data');

echo "PASS: Titan AI Workforce extension-owned manifest contract\n";
