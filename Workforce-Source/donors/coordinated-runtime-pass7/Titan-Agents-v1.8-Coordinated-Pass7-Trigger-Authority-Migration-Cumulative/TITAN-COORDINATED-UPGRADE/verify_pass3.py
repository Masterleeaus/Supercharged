#!/usr/bin/env python3
import hashlib,json,sys,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
core=ROOT/'Agents/ai-agent.zip'; errors=[]
def need(c,m):
    if not c: errors.append(m)
need(core.is_file(),'ai-agent.zip missing')
with zipfile.ZipFile(core) as z:
    need(z.testzip() is None,'ai-agent.zip CRC failure')
    need('tools/verify_titan_three_system_pass3.py' in z.namelist(),'Pass 3 core verifier missing')
    d=json.loads(z.read('extension.json')); need(d.get('version')=='1.8','core version mismatch')
contract=json.loads((ROOT/'TITAN-COORDINATED-UPGRADE/TITAN-THREE-SYSTEM-PASS03-AGENT-RUNTIME-CONTRACT.json').read_text())
schema=(ROOT/'TITAN-COORDINATED-UPGRADE/titan-agent-runtime-v1.schema.json').read_bytes()
need(hashlib.sha256(schema).hexdigest()==contract.get('protocol_schema_sha256'),'protocol schema hash mismatch')
if errors:
 print('TITAN_AGENT_BUNDLE_PASS3: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_AGENT_BUNDLE_PASS3: PASS')
