#!/usr/bin/env python3
import zipfile,json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; z=ROOT/'AI. Chat Pro'/'ai-chat-pro.zip'; errors=[]
with zipfile.ZipFile(z) as f:
 names=set(f.namelist())
 for rel in ['docs/TITAN-FOUR-SYSTEM-PASS07-TRIGGER-AUTHORITY-MIGRATION.json','tools/verify_titan_four_system_pass7.py']:
  if rel not in names: errors.append('missing '+rel)
 ext=json.loads(f.read('extension.json'))
 if ext.get('version')!='4.4': errors.append('core version must be 4.4')
 provider=f.read('System/AIChatProServiceProvider.php').decode()
 if "'business_trigger_authority' => 'titan_signal_workforce'" not in provider: errors.append('trigger authority awareness missing')
if errors:
 print('TITAN_CHATPRO_OUTER_PASS7: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_CHATPRO_OUTER_PASS7: PASS')
