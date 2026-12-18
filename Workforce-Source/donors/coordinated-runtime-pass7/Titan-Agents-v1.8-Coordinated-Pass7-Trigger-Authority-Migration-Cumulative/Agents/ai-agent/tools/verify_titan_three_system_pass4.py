#!/usr/bin/env python3
from __future__ import annotations
import json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; errors=[]
def need(c,m):
    if not c: errors.append(m)
contract=json.loads((ROOT/'docs/TITAN-THREE-SYSTEM-PASS04-TITAN-AGENT-RUNTIME.json').read_text())
need(contract.get('pass')==4,'pass mismatch'); need(contract.get('transport')=='titan.agent-runtime.transport/1','transport mismatch')
need(json.loads((ROOT/'extension.json').read_text()).get('version')=='1.8','Agent Runtime version must be 1.8')
for rel in ['System/Runtime/TitanAgentRuntime.php','System/Runtime/TitanAgentRuntimeTransport.php','System/Runtime/RuntimeProfile.php','System/Runtime/Services/RuntimeProfileResolver.php','System/Runtime/Services/RuntimeConversationStore.php','System/Runtime/Services/RuntimeMemoryContext.php','System/Runtime/Services/RuntimePromptBuilder.php']:
    need((ROOT/rel).is_file(),f'missing {rel}')
runtime=(ROOT/'System/Runtime/TitanAgentRuntime.php').read_text()
need('AIAgentChatService' in runtime,'existing model service not wired'); need('ToolCallingService' in runtime,'tool-call parser not wired')
need('RuntimeIdentityContext::runWith' in runtime,'runtime identity scope missing'); need("status: 'tool_proposal'" in runtime,'proposal-only tool path missing')
need('ActionDispatcher' not in runtime,'runtime must not call ActionDispatcher'); need('WorkflowEngine' not in runtime,'runtime must not call WorkflowEngine')
need('->execute(' not in runtime or 'transport' not in runtime.lower(),'unexpected direct action execution seam')
provider=(ROOT/'System/AIAgentServiceProvider.php').read_text(); need("titan.agent-runtime.transport/1" in provider,'transport binding missing'); need("'tool_mode' => 'proposal-only'" in provider,'proposal-only descriptor missing')
need((ROOT/'System/Engine/WorkflowEngine.php').is_file(),'legacy WorkflowEngine must remain until Pass 6')
if errors:
 print('TITAN_THREE_SYSTEM_PASS4_AGENT_RUNTIME: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_THREE_SYSTEM_PASS4_AGENT_RUNTIME: PASS')
