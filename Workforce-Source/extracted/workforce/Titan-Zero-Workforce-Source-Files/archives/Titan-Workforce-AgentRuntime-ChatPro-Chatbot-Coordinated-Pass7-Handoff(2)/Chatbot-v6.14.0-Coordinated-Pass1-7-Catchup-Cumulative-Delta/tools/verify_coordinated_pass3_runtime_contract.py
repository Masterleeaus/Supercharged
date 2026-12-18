#!/usr/bin/env python3
from pathlib import Path
import json,sys,hashlib
R=Path(__file__).resolve().parents[1];e=[]
def need(p,*ss):
 q=R/p
 if not q.exists():e.append(f'{p}: missing');return''
 t=q.read_text(errors='replace')
 for s in ss:
  if s not in t:e.append(f'{p}: missing {s!r}')
 return t
need('System/Support/AgentRuntimeProtocol.php','titan.agent-runtime/1','titan.agent-runtime.transport/1','authoritative_business_execution','requires_governance','execution_claimed')
need('config/chatbot.php',"'direct_runtime_invocation' => false")
s=json.loads((R/'schemas/titan-agent-runtime-v1.schema.json').read_text())
if s.get('$defs',{}).get('toolProposal',{}).get('properties',{}).get('requires_governance',{}).get('const') is not True:e.append('governance schema drift')
if e:
 print('CHATBOT_COORD_PASS3: FAIL');[print(' -',x) for x in e];sys.exit(1)
print('CHATBOT_COORD_PASS3: PASS')
