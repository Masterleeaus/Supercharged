#!/usr/bin/env python3
import zipfile,json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; z=ROOT/'Agents'/'ai-agent.zip'; errors=[]
with zipfile.ZipFile(z) as f:
 names=set(f.namelist())
 for rel in ['System/Triggers/AgentTriggerSignalGateway.php','System/Triggers/ScheduleTriggerSignalDispatcher.php','System/Runtime/LegacyWorkflowRecipeRuntime.php','System/Runtime/LegacyTriggerScanRuntime.php','docs/TITAN-FOUR-SYSTEM-PASS07-TRIGGER-AUTHORITY-MIGRATION.json','tools/verify_titan_four_system_pass7.py']:
  if rel not in names: errors.append('missing '+rel)
 cmd=f.read('System/Console/Commands/ProcessWorkflowTriggersCommand.php').decode(); web=f.read('System/Http/Controllers/Webhook/GenericWebhookController.php').decode(); delayed=f.read('System/Jobs/ExecuteDelayedActionJob.php').decode(); provider=f.read('System/AIAgentServiceProvider.php').decode(); ext=json.loads(f.read('extension.json'))
 if 'WorkflowEngine' in cmd: errors.append('scheduled command still owns WorkflowEngine')
 if 'WorkflowEngine' in web: errors.append('webhook still owns WorkflowEngine')
 if 'WorkflowEngine' in delayed: errors.append('delayed job still owns WorkflowEngine')
 if "->command('ai-agent:process-triggers')->everyMinute()" in provider: errors.append('Agents still owns minute scheduler')
 if "'business_trigger_authority' => 'titan_signal_workforce'" not in provider: errors.append('trigger authority descriptor missing')
 if ext.get('version')!='1.8': errors.append('core version must be 1.8')
if errors:
 print('TITAN_AGENTS_OUTER_PASS7: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_AGENTS_OUTER_PASS7: PASS')
