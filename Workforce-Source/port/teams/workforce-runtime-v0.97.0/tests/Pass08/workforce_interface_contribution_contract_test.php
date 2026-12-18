<?php

declare(strict_types=1);

$root = dirname(__DIR__, 2);
$source = file_get_contents($root.'/System/Services/WorkforceStructuredOutputService.php');
$fail = static function (string $message): never { fwrite(STDERR, "FAIL: {$message}\n"); exit(1); };
foreach ([
    "'contribution_schema' => 'titan.apps.interface-contribution/1'",
    "'composition_owner' => 'titan_apps_interface_runtime'",
    "'editing_owner' => 'titan_apps_builder'",
    "'provider_ui_ownership' => false",
    "'interface_runtime_composition_required' => true",
    "'builder_is_editing_authority' => true",
    "'arbitrary_executable_ui_allowed' => false",
    "'company_boundary' => 'company_id'",
] as $needle) {
    if (! str_contains($source, $needle)) $fail('missing contribution marker: '.$needle);
}
if (preg_match('/company_boundary[\'\"\s=>]+tenant_(?:id|company_id)/', $source)) $fail('legacy tenant field became authority boundary');
echo "PASS: Workforce Interface Runtime contribution contract\n";
