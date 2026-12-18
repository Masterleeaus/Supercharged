#!/usr/bin/env python3
from __future__ import annotations
import json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; errors=[]
def need(c,m):
    if not c: errors.append(m)
contract=json.loads((ROOT/'docs/TITAN-THREE-SYSTEM-PASS04-TITAN-AGENT-RUNTIME.json').read_text())
need(contract.get('pass')==4,'pass mismatch'); need(json.loads((ROOT/'extension.json').read_text()).get('version')=='4.4','Chat Pro version must be 4.4')
protocol=(ROOT/'System/Runtime/AgentRuntimeProtocol.php').read_text(); need("TRANSPORT = 'titan.agent-runtime.transport/1'" in protocol,'transport discovery constant missing'); need('assertDescriptor' in protocol,'runtime descriptor validation missing')
provider=(ROOT/'System/AIChatProServiceProvider.php').read_text(); need('titan.ai-chat-pro.agent-runtime-availability/1' in provider,'runtime availability descriptor missing'); need('surface_executes_business_tools' in provider,'surface authority declaration missing')
connector=(ROOT/'System/Connectors/ConnectorToolService.php').read_text(); need('handleToolCall' in connector,'connector path must remain until Pass 12')
if errors:
 print('TITAN_THREE_SYSTEM_PASS4_CHAT_PRO: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_THREE_SYSTEM_PASS4_CHAT_PRO: PASS')
