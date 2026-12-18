<?php

declare(strict_types=1);

$root = dirname(__DIR__, 2);
$service = (string) file_get_contents($root.'/System/Services/WorkforceStructuredOutputService.php');
$ui = (string) file_get_contents($root.'/System/Services/WorkforceUiCapabilityRegistryService.php');
$fail = static function (string $message): never { fwrite(STDERR, "FAIL: {$message}\n"); exit(1); };

if (str_contains($service, '\'data\' => $runtimeOutput')) $fail('raw runtime output still flows directly into presentation capability_result');
foreach (["'projection_required' => true", "'raw_provider_fields_allowed' => false", "'company_boundary' => 'company_id'"] as $needle) {
    if (! str_contains($service, $needle)) $fail('missing projection safety marker: '.$needle);
}
foreach (["['zero','go','hub']", "'titan_bos','titan-bos','bos','command','owner','manager','business','onboarding'", "=> 'zero'"] as $needle) {
    if (! str_contains(str_replace(' ', '', $ui), str_replace(' ', '', $needle))) $fail('canonical UI surface policy missing: '.$needle);
}
if (str_contains($ui, "['titan_bos','titan_go','titan_hub','onboarding']")) $fail('legacy surfaces are still canonical UI surfaces');

echo "PASS: Workforce projection security contract\n";
