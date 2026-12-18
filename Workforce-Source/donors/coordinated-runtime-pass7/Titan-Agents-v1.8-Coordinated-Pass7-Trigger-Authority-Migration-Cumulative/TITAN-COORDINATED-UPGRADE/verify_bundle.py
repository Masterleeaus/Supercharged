#!/usr/bin/env python3
from __future__ import annotations
import io,json,sys,zipfile
from pathlib import Path,PurePosixPath
ROOT=Path(__file__).resolve().parents[1]
PLAN_ID='6bb234ac-d390-4a3f-8be2-666f5dec8a81'
errors=[]
freeze=ROOT/'TITAN-COORDINATED-UPGRADE'/'TITAN-THREE-SYSTEM-ARCHITECTURE-FREEZE.json'
if not freeze.exists(): errors.append('missing architecture freeze')
else:
    try:d=json.loads(freeze.read_text())
    except Exception as e: errors.append(f'invalid architecture freeze: {e}'); d={}
    if d.get('plan_id')!=PLAN_ID: errors.append('PLAN_ID mismatch')
    if d.get('pass')!=1: errors.append('pass mismatch')
for zpath in sorted(ROOT.rglob('*.zip')):
    try:
        with zipfile.ZipFile(zpath) as z:
            bad=z.testzip()
            if bad: errors.append(f'CRC failure {zpath.relative_to(ROOT)}:{bad}')
            for i in z.infolist():
                n=i.filename
                p=PurePosixPath(n.replace('\\','/'))
                if '\\' in n: errors.append(f'non-POSIX path {zpath.relative_to(ROOT)}:{n}')
                if p.is_absolute() or '..' in p.parts: errors.append(f'unsafe path {zpath.relative_to(ROOT)}:{n}')
                if '__MACOSX' in p.parts or p.name=='.DS_Store': errors.append(f'junk path {zpath.relative_to(ROOT)}:{n}')
    except zipfile.BadZipFile as e: errors.append(f'bad zip {zpath.relative_to(ROOT)}:{e}')
if errors:
    print('TITAN_COORDINATED_OUTER_PASS1: FAIL')
    for e in errors: print('ERROR:',e)
    sys.exit(1)
print('TITAN_COORDINATED_OUTER_PASS1: PASS')
