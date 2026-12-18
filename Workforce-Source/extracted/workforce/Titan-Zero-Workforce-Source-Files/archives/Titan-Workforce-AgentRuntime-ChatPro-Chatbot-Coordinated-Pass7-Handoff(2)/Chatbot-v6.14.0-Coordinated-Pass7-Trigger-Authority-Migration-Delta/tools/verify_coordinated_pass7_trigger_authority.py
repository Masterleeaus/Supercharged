#!/usr/bin/env python3
import json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; errors=[]
def need(c,m):
    if not c: errors.append(m)
def text(rel):
    p=ROOT/rel; need(p.is_file(),f'missing {rel}'); return p.read_text(encoding='utf-8') if p.is_file() else ''
meta=json.loads(text('TITAN-COORDINATED-UPGRADE/TITAN-FOUR-SYSTEM-PASS07-TRIGGER-AUTHORITY-MIGRATION.json'))
need(meta.get('primary_ui')=='chatbot','Chatbot must remain primary UI')
need(meta.get('surfaces')==['titan-hub','titan-bos','titan-go'],'surface list drifted')
need(meta.get('business_trigger_authority')=='titan_signal_workforce','Chatbot must know business triggers belong to Titan Signal + Workforce')
need(meta.get('direct_trigger_execution_authority') is False,'Chatbot must not execute business triggers')
need(meta.get('channel_conversation_path')=='lightweight_runtime_allowed','lightweight conversation path declaration missing')
if errors:
 print('TITAN_CHATBOT_PASS7: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_CHATBOT_PASS7: PASS')
