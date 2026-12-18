<?php

declare(strict_types=1);

$root = dirname(__DIR__, 2);
foreach ([
    'System/DTO/AuthorityContext.php',
    'System/DTO/ActorContext.php',
    'System/DTO/RuntimeContext.php',
    'System/DTO/ExecutionIntent.php',
    'System/DTO/PlanConstraint.php',
    'System/DTO/PlanDependency.php',
    'System/DTO/PlanInput.php',
    'System/DTO/PlanOutput.php',
    'System/DTO/RetryPolicy.php',
    'System/DTO/WorkforceAssignment.php',
    'System/DTO/PlanStep.php',
    'System/DTO/PlanEnvelope.php',
    'System/DTO/ValidationIssue.php',
    'System/DTO/ValidationReport.php',
    'System/Contracts/PlanValidatorContract.php',
    'System/Services/PlanValidator.php',
] as $relative) {
    require_once $root . '/' . $relative;
}

use App\Extensions\TitanAICore\System\DTO\ActorContext;
use App\Extensions\TitanAICore\System\DTO\ExecutionIntent;
use App\Extensions\TitanAICore\System\DTO\PlanEnvelope;
use App\Extensions\TitanAICore\System\DTO\RuntimeContext;
use App\Extensions\TitanAICore\System\Services\PlanValidator;

$validator = new PlanValidator();
$untrustedActor = new ActorContext('actor-1', 'human', 'company-1', [], 1, false);
$untrustedContext = new RuntimeContext('company-1', $untrustedActor, 't', 'c', 'cause', 'root', 'op', 'idem');
$report = $validator->validate(new PlanEnvelope('plan-1', $untrustedContext, new ExecutionIntent('test', 'test')));
if (($report->errors[0]->code ?? null) !== 'UNTRUSTED_ACTOR_CONTEXT') {
    fwrite(STDERR, "validator did not reject untrusted actor first\n"); exit(1);
}

$trustedWrongTenantActor = new ActorContext('actor-1', 'human', 'company-2', [], 1, true, 'test');
$mismatchContext = new RuntimeContext('company-1', $trustedWrongTenantActor, 't', 'c', 'cause', 'root', 'op', 'idem');
$report = $validator->validate(new PlanEnvelope('plan-2', $mismatchContext, new ExecutionIntent('test', 'test')));
if (($report->errors[0]->code ?? null) !== 'COMPANY_CONTEXT_MISMATCH') {
    fwrite(STDERR, "validator did not reject actor/runtime company mismatch first\n"); exit(1);
}

$trustedActor = new ActorContext('actor-1', 'human', 'company-1', [], 1, true, 'test');
$trustedContext = new RuntimeContext('company-1', $trustedActor, 't', 'c', 'cause', 'root', 'op', 'idem');
$report = $validator->validate(new PlanEnvelope('plan-3', $trustedContext, new ExecutionIntent('test', 'test')));
if (($report->errors[0]->code ?? null) !== 'PLAN_HAS_NO_STEPS') {
    fwrite(STDERR, "trusted empty plan should fail closed because it has no executable steps\n"); exit(1);
}

$valid = new PlanEnvelope(
    'plan-4',
    $trustedContext,
    new ExecutionIntent('test', 'test'),
    [new \App\Extensions\TitanAICore\System\DTO\PlanStep('step-1', 'Test', 'test.execute')]
);
$report = $validator->validate($valid);
if (!$report->valid || !$report->executable || $report->errors !== []) {
    fwrite(STDERR, "valid acyclic typed plan should pass deterministic validation\n"); exit(1);
}

fwrite(STDOUT, "Plan validation security test: PASS\n");
