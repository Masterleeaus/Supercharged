#!/usr/bin/env python3
from __future__ import annotations
import json,sys,zipfile
from pathlib import Path,PurePosixPath
ROOT=Path(__file__).resolve().parents[1]
errors=[]
def need(c,m):
    if not c: errors.append(m)
contract=ROOT/'TITAN-COORDINATED-UPGRADE'/'TITAN-THREE-SYSTEM-PASS02-RUNTIME-IDENTITY.json'
need(contract.exists(),'missing Pass 2 contract')
if contract.exists():
    d=json.loads(contract.read_text()); need(d.get('pass')==2,'Pass 2 contract mismatch'); need(d.get('canonical_company_boundary')=='company_id','company boundary mismatch')
core=ROOT/'AI. Chat Pro'/'ai-chat-pro.zip'
need(core.exists(),'missing ai-chat-pro.zip')
if core.exists():
    with zipfile.ZipFile(core) as z:
        need(z.testzip() is None,'ai-chat-pro.zip CRC failure')
        names=set(z.namelist())
        for rel in ['System/Runtime/RuntimeIdentity.php','System/Runtime/RuntimeContextStore.php','System/Models/AIChatProRuntimeContext.php','database/migrations/2026_08_21_000001_add_titan_runtime_identity.php','tools/verify_titan_three_system_pass2.py']:
            need(rel in names,f'ai-chat-pro.zip missing {rel}')
        try: ext=json.loads(z.read('extension.json'))
        except Exception as e: errors.append(f'bad core extension.json: {e}'); ext={}
        need(ext.get('version') in {'3.9','4.0','4.1','4.2','4.3','4.4'},'ai-chat-pro core must preserve Pass 2+ version compatibility')
for zpath in sorted((ROOT/'AI. Chat Pro').glob('*.zip')):
    with zipfile.ZipFile(zpath) as z:
        need(z.testzip() is None,f'CRC failure {zpath.name}')
        for n in z.namelist():
            p=PurePosixPath(n)
            need('\\' not in n,f'non-POSIX path {zpath.name}:{n}')
            need(not p.is_absolute() and '..' not in p.parts,f'unsafe path {zpath.name}:{n}')
if errors:
    print('TITAN_COORDINATED_OUTER_PASS2_CHATPRO: FAIL')
    for e in errors: print('ERROR:',e)
    sys.exit(1)
print('TITAN_COORDINATED_OUTER_PASS2_CHATPRO: PASS')
