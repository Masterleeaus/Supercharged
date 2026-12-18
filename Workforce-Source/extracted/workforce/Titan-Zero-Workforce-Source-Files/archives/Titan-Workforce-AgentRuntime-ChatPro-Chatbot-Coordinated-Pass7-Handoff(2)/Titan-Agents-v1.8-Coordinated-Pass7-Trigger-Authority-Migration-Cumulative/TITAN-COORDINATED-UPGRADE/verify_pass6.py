#!/usr/bin/env python3
import zipfile,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; z=ROOT/'Agents'/'ai-agent.zip'; errors=[]
with zipfile.ZipFile(z) as f:
 names=set(f.namelist())
 for rel in ['System/Engine/WorkflowStepExecutor.php','System/Engine/WorkflowGovernanceProposalGateway.php','docs/TITAN-FOUR-SYSTEM-PASS06-WORKFLOW-SUBORDINATION.json','tools/verify_titan_four_system_pass6.py']:
  if rel not in names: errors.append('missing '+rel)
 engine=f.read('System/Engine/WorkflowEngine.php').decode(); path=f.read('System/Actions/PathAction.php').decode(); status=f.read('System/Enums/WorkflowRunStatusEnum.php').decode()
 if 'WorkflowStepExecutor $stepExecutor' not in engine: errors.append('WorkflowEngine not subordinated')
 if 'ActionDispatcher $dispatcher' in engine: errors.append('WorkflowEngine still directly owns dispatcher')
 if 'awaiting_governance' not in status: errors.append('awaiting governance status missing')
 if 'ActionDispatcher' in path: errors.append('PathAction bypass remains')
if errors:
 print('TITAN_AGENTS_OUTER_PASS6: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_AGENTS_OUTER_PASS6: PASS')
