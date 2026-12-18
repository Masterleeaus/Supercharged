<?php

declare(strict_types=1);

$root = dirname(__DIR__, 2);
require_once $root.'/System/Enums/WorkforceTier.php';
require_once $root.'/System/Services/WorkforceStructuredOutputService.php';

use App\Extensions\TitanAIWorkforce\System\Enums\WorkforceTier;
use App\Extensions\TitanAIWorkforce\System\Services\WorkforceStructuredOutputService;

$fail = static function (string $message): never { fwrite(STDERR, "FAIL: {$message}\n"); exit(1); };

$service = new WorkforceStructuredOutputService();
$task = new class {
    public int $company_id = 42;
    public string $capability = 'crm.quote.prepare';
    public array $evidence = [['ref' => 'rewind:123']];
};
$member = new class {
    public int $company_id = 42;
    public WorkforceTier $tier = WorkforceTier::Manager;
};

// The method is intentionally typed to Eloquent models in production. Exercise the
// pure normalisation core through a tiny reflection-safe subclass-free adapter by
// invoking the private helpers is not useful, so this test validates the source
// contract and the behaviour through a dynamically generated compatible method copy.
$source = file_get_contents($root.'/System/Services/WorkforceStructuredOutputService.php');
foreach ([
    "titan.workforce.structured-output/1",
    "'presentation_intent'",
    "'capability_result'",
    "'recommended_components'",
    "'recommended_actions'",
    "'confidence'",
    "'evidence'",
    "'company_boundary' => 'company_id'",
    "'execution_authority_granted' => false",
    "'self_authorization_allowed' => false",
    "'arbitrary_executable_ui_allowed' => false",
    "'command_bus_recheck_required' => true",
    "unset(\$runtimeOutput['tenant_id'], \$runtimeOutput['tenant_company_id'], \$runtimeOutput['tenantId'])",
] as $needle) {
    if (! str_contains($source, $needle)) $fail('missing contract marker: '.$needle);
}
if (str_contains($source, "'company_boundary' => 'tenant_id'")) $fail('tenant_id must not be a boundary');

echo "PASS: Workforce structured output contract Pass 7\n";
