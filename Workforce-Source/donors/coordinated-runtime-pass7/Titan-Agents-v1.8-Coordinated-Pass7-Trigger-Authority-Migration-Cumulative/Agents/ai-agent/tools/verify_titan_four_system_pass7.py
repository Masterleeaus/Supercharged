#!/usr/bin/env python3
import json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; errors=[]
def need(c,m):
    if not c: errors.append(m)
def text(rel):
    p=ROOT/rel; need(p.is_file(),f'missing {rel}'); return p.read_text(encoding='utf-8') if p.is_file() else ''
cmd=text('System/Console/Commands/ProcessWorkflowTriggersCommand.php')
engine=text('System/Engine/WorkflowEngine.php')
web=text('System/Http/Controllers/Webhook/GenericWebhookController.php')
delayed=text('System/Jobs/ExecuteDelayedActionJob.php')
gateway=text('System/Triggers/AgentTriggerSignalGateway.php')
dispatcher=text('System/Triggers/ScheduleTriggerSignalDispatcher.php')
legacy=text('System/Runtime/LegacyWorkflowRecipeRuntime.php')
scan=text('System/Runtime/LegacyTriggerScanRuntime.php')
provider=text('System/AIAgentServiceProvider.php')
need('WorkflowEngine' not in cmd,'scheduled trigger command must not depend on WorkflowEngine')
need("processScheduledWorkflows" not in cmd,'scheduled trigger command must not call legacy engine scheduler')
need('WorkflowEngine' not in web,'generic webhook controller must not depend on WorkflowEngine')
need('WorkflowEngine' not in delayed,'delayed job must not depend on WorkflowEngine')
need("agent.runtime.trigger.requested" in gateway,'canonical Agent trigger signal event missing')
need("titan.agent-trigger/1" in gateway,'canonical Agent trigger schema missing')
need("bound('titan.signal')" in gateway or 'bound(self::SIGNAL)' in gateway,'trigger gateway must require Titan Signal')
need('run($workflow' not in dispatcher,'schedule dispatcher must not directly execute workflow')
need('fireWebhookTrigger' not in web,'webhook controller must not fire legacy engine directly')
need("titan.agent-runtime.legacy-workflow/1" in legacy,'Workforce-invoked legacy recipe runtime transport missing')
need("titan.agent-runtime.legacy-trigger-scan/1" in scan,'Workforce-owned legacy trigger scan transport missing')
need('ScheduleTriggerSignalDispatcher $dispatcher' in scan,'legacy trigger scan must only invoke signal dispatcher')
need('WorkflowEngine $engine' in legacy,'legacy recipe runtime may invoke subordinate WorkflowEngine only after Workforce task authority exists')
need("'business_trigger_authority' => 'titan_signal_workforce'" in provider,'runtime descriptor must declare migrated trigger authority')
need("->command('ai-agent:process-triggers')->everyMinute()" not in provider,'Agents must not own an every-minute business scheduler')
ext=json.loads(text('extension.json')); need(ext.get('version')=='1.8','Agent Runtime version must be 1.8')
if errors:
 print('TITAN_AGENT_RUNTIME_PASS7: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_AGENT_RUNTIME_PASS7: PASS')
