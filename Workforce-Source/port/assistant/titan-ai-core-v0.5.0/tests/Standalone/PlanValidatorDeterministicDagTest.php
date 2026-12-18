<?php

declare(strict_types=1);

$root = dirname(__DIR__, 2);
foreach ([
    'System/DTO/AuthorityContext.php','System/DTO/ActorContext.php','System/DTO/RuntimeContext.php','System/DTO/ExecutionIntent.php',
    'System/DTO/PlanConstraint.php','System/DTO/PlanDependency.php','System/DTO/PlanInput.php','System/DTO/PlanOutput.php',
    'System/DTO/RetryPolicy.php','System/DTO/WorkforceAssignment.php','System/DTO/PlanStep.php','System/DTO/PlanEnvelope.php',
    'System/DTO/ValidationIssue.php','System/DTO/ValidationReport.php','System/Contracts/PlanValidatorContract.php','System/Services/PlanValidator.php',
] as $relative) require_once $root.'/'.$relative;

use App\Extensions\TitanAICore\System\DTO\ActorContext;
use App\Extensions\TitanAICore\System\DTO\ExecutionIntent;
use App\Extensions\TitanAICore\System\DTO\PlanDependency;
use App\Extensions\TitanAICore\System\DTO\PlanEnvelope;
use App\Extensions\TitanAICore\System\DTO\PlanInput;
use App\Extensions\TitanAICore\System\DTO\PlanOutput;
use App\Extensions\TitanAICore\System\DTO\PlanStep;
use App\Extensions\TitanAICore\System\DTO\RuntimeContext;
use App\Extensions\TitanAICore\System\DTO\WorkforceAssignment;
use App\Extensions\TitanAICore\System\Services\PlanValidator;

function assert_code($report, string $code): void {
    foreach ($report->errors as $e) if ($e->code === $code) return;
    fwrite(STDERR, "missing expected validation code {$code}\n"); exit(1);
}

$actor = new ActorContext('actor','human','company-1',['*'],2,true,'host-auth');
$ctx = new RuntimeContext('company-1',$actor,'trace','corr','cause','root','op','idem', routingHints:[
    'available_capabilities'=>['crm.read','crm.complete'],
    'available_providers'=>['crm'],
    'capability_providers'=>['crm.read'=>'crm','crm.complete'=>'crm'],
]);
$intent = new ExecutionIntent('job.complete','Complete a job');
$v = new PlanValidator();

$valid = new PlanEnvelope('valid',$ctx,$intent,[
    new PlanStep('read','Read job','crm.read',outputs:[new PlanOutput('job','object')]),
    new PlanStep('complete','Complete job','crm.complete',[new PlanDependency('read')],[new PlanInput('job','object','step.read.job')],workforceAssignment:new WorkforceAssignment('manager','ops',1)),
]);
$r=$v->validate($valid); if(!$r->valid||!$r->executable){fwrite(STDERR,"valid DAG rejected\n");exit(1);}

$cycle = new PlanEnvelope('cycle',$ctx,$intent,[
    new PlanStep('a','A','crm.read',[new PlanDependency('b')]),
    new PlanStep('b','B','crm.complete',[new PlanDependency('a')]),
]);
assert_code($v->validate($cycle),'DAG_CYCLE_DETECTED');

$missing = new PlanEnvelope('missing',$ctx,$intent,[new PlanStep('a','A','crm.read',[new PlanDependency('nope')])]);
assert_code($v->validate($missing),'MISSING_DEPENDENCY');

$badCapability = new PlanEnvelope('cap',$ctx,$intent,[new PlanStep('a','A','unknown.action')]);
assert_code($v->validate($badCapability),'CAPABILITY_UNAVAILABLE');

$lowActor = new ActorContext('actor','human','company-1',[],0,true,'host-auth');
$lowCtx = new RuntimeContext('company-1',$lowActor,'trace','corr','cause','root','op','idem');
$authority = new PlanEnvelope('auth',$lowCtx,$intent,[new PlanStep('a','A','crm.read',workforceAssignment:new WorkforceAssignment('manager','ops',1))]);
assert_code($v->validate($authority),'INSUFFICIENT_AUTHORITY');

fwrite(STDOUT,"Deterministic DAG validator test: PASS\n");
