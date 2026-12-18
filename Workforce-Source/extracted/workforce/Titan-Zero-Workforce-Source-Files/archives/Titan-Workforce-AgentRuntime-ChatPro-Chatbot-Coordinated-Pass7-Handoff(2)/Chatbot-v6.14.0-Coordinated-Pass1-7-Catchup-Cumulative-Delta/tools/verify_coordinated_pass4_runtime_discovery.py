#!/usr/bin/env python3
from pathlib import Path
import sys
R=Path(__file__).resolve().parents[1];e=[]
def need(p,*ss):
 q=R/p
 if not q.exists():e.append(f'{p}: missing');return''
 t=q.read_text(errors='replace')
 for s in ss:
  if s not in t:e.append(f'{p}: missing {s!r}')
 return t
d=need('System/Services/AgentRuntimeDiscoveryService.php','AgentRuntimeProtocol::TRANSPORT','discovery-only','descriptor()','available()')
# Guard against accidental runtime invocation from new discovery source.
for forbidden in ['->execute(', '->stream(', 'RuntimeRequest(']:
 if forbidden in d:e.append(f'discovery service invokes runtime: {forbidden}')
need('System/Services/ChatbotPlatformStatusService.php',"'agent_runtime' => $this->agentRuntime->descriptor()","'primary_ui' => true","'direct_runtime_invocation' => false")
need('System/ChatbotServiceProvider.php','AgentRuntimeDiscoveryService::class')
if e:
 print('CHATBOT_COORD_PASS4: FAIL');[print(' -',x) for x in e];sys.exit(1)
print('CHATBOT_COORD_PASS4: PASS')
