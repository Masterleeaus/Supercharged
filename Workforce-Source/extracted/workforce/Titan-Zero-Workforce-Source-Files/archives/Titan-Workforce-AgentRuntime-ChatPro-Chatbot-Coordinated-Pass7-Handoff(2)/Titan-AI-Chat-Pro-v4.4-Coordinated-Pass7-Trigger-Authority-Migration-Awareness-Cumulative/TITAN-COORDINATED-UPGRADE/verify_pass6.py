#!/usr/bin/env python3
import zipfile,json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; z=ROOT/'AI. Chat Pro'/'ai-chat-pro.zip'; errors=[]
with zipfile.ZipFile(z) as f:
 names=set(f.namelist())
 for rel in ['docs/TITAN-FOUR-SYSTEM-PASS06-WORKFLOW-SUBORDINATION.json','tools/verify_titan_four_system_pass6.py']:
  if rel not in names: errors.append('missing '+rel)
 ext=json.loads(f.read('extension.json'));
 if ext.get('version')!='4.4': errors.append('core version must be 4.4')
if errors:
 print('TITAN_CHATPRO_OUTER_PASS6: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_CHATPRO_OUTER_PASS6: PASS')
