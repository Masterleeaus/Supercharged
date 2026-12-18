#!/usr/bin/env python3
import json,sys,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; core=ROOT/'AI. Chat Pro/ai-chat-pro.zip'; errors=[]
def need(c,m):
    if not c: errors.append(m)
need(core.is_file(),'ai-chat-pro.zip missing')
if core.is_file():
    with zipfile.ZipFile(core) as z:
        need(z.testzip() is None,'ai-chat-pro.zip CRC failure'); names=set(z.namelist())
        for rel in ['System/Runtime/ConversationSurfaceProfile.php','tools/verify_titan_four_system_pass5.py','docs/TITAN-FOUR-SYSTEM-PASS05-RUNTIME-PROFILE-BINDING.json']:
            need(rel in names,f'core missing {rel}')
        d=json.loads(z.read('extension.json')); need(d.get('version')=='4.4','core version mismatch')
        surface=z.read('System/Runtime/ConversationSurfaceProfile.php').decode()
        need("ID = 'ai-chat-pro-advanced'" in surface,'advanced surface ID missing')
        need("'runtime_profile_id' => null" in surface,'advanced surface must not select employee runtime profile')
contract=json.loads((ROOT/'TITAN-COORDINATED-UPGRADE/TITAN-FOUR-SYSTEM-PASS05-RUNTIME-PROFILE-BINDING.json').read_text())
need(contract.get('runtime_profile_binding')=='workforce-selected','profile binding mismatch')
if errors:
    print('TITAN_CHATPRO_BUNDLE_PASS5: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_CHATPRO_BUNDLE_PASS5: PASS')
