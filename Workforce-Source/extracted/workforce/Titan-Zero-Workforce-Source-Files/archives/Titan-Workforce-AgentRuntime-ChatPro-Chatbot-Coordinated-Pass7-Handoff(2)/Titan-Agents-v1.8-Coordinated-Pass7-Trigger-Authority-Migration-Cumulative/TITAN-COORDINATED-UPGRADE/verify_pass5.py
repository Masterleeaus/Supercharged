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
        for rel in ['System/Runtime/RuntimeProfile.php','System/Runtime/Services/RuntimeProfileResolver.php','tools/verify_titan_four_system_pass5.py','docs/TITAN-FOUR-SYSTEM-PASS05-RUNTIME-PROFILE-BINDING.json']:
            need(rel in names,f'core missing {rel}')
        d=json.loads(z.read('extension.json')); need(d.get('version')=='1.8','core version mismatch')
        resolver=z.read('System/Runtime/Services/RuntimeProfileResolver.php').decode()
        need('hash_equals($identityProfileId, $declaredProfileId)' in resolver,'core does not enforce Workforce profile identity')
        need("?? 'default'" not in resolver and "?: 'default'" not in resolver,'core still defaults Workforce runtime profile')
contract=json.loads((ROOT/'TITAN-COORDINATED-UPGRADE/TITAN-FOUR-SYSTEM-PASS05-RUNTIME-PROFILE-BINDING.json').read_text())
need(contract.get('profile_authority')=='titan-ai-workforce','profile authority mismatch')
if errors:
    print('TITAN_AGENT_BUNDLE_PASS5: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_AGENT_BUNDLE_PASS5: PASS')
