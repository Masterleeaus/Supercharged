#!/usr/bin/env python3
import json,sys,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; core=ROOT/'Agents/ai-agent.zip'; errors=[]
def need(c,m):
    if not c: errors.append(m)
need(core.is_file(),'ai-agent.zip missing')
if core.is_file():
 with zipfile.ZipFile(core) as z:
  need(z.testzip() is None,'ai-agent.zip CRC failure'); names=set(z.namelist())
  for rel in ['System/Runtime/TitanAgentRuntime.php','System/Runtime/TitanAgentRuntimeTransport.php','tools/verify_titan_three_system_pass4.py']:
   need(rel in names,f'core missing {rel}')
  d=json.loads(z.read('extension.json')); need(d.get('version')=='1.8','core version mismatch')
contract=json.loads((ROOT/'TITAN-COORDINATED-UPGRADE/TITAN-THREE-SYSTEM-PASS04-TITAN-AGENT-RUNTIME.json').read_text())
need(contract.get('transport')=='titan.agent-runtime.transport/1','Pass 4 transport mismatch')
if errors:
 print('TITAN_AGENT_BUNDLE_PASS4: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_AGENT_BUNDLE_PASS4: PASS')
