#!/usr/bin/env python3
from pathlib import Path
import json,sys
R=Path(__file__).resolve().parents[1]; e=[]
def need(path,*ss):
 p=R/path
 if not p.exists(): e.append(f'{path}: missing'); return ''
 t=p.read_text(errors='replace')
 for s in ss:
  if s not in t:e.append(f'{path}: missing {s!r}')
 return t
need('config/chatbot.php',"'role' => 'primary-ui'","'primary_ui' => true","'consequential_execution_authority' => false",'Titan Hub','Titan BOS','Titan Go')
need('System/Capabilities/ChatbotPlatformCapabilities.php','chatbot.primary-ui','chatbot.workforce-surface','chatbot.agent-runtime-aware')
j=json.loads((R/'TITAN-COORDINATED-UPGRADE/TITAN-FOUR-SYSTEM-PASS01-ARCHITECTURE-FREEZE.json').read_text())
if j.get('chatbot',{}).get('execution_authority')!='none':e.append('execution authority drift')
if e:
 print('CHATBOT_COORD_PASS1: FAIL'); [print(' -',x) for x in e]; sys.exit(1)
print('CHATBOT_COORD_PASS1: PASS')
