#!/usr/bin/env python3
import json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; errors=[]
def need(c,m):
    if not c: errors.append(m)
def text(rel):
    p=ROOT/rel; need(p.is_file(),f'missing {rel}'); return p.read_text() if p.is_file() else ''
meta=json.loads(text('TITAN-COORDINATED-UPGRADE/TITAN-FOUR-SYSTEM-PASS06-WORKFLOW-SUBORDINATION.json'))
need(meta.get('primary_ui')=='chatbot','Chatbot must remain primary UI')
need(meta.get('surfaces')==['titan-hub','titan-bos','titan-go'],'surface list drifted')
need(meta.get('legacy_agents_workflow_authority')=='subordinate_interaction_only','Chatbot must know Agents workflow is subordinate')
need(meta.get('direct_business_execution_authority') is False,'Chatbot must not gain business execution authority in Pass 6')
if errors:
 print('TITAN_CHATBOT_PASS6: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_CHATBOT_PASS6: PASS')
