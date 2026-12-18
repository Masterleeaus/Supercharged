#!/usr/bin/env python3
import json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; errors=[]
def need(c,m):
    if not c: errors.append(m)
def text(rel):
    p=ROOT/rel; need(p.is_file(),f'missing {rel}'); return p.read_text() if p.is_file() else ''
meta=json.loads(text('docs/TITAN-FOUR-SYSTEM-PASS06-WORKFLOW-SUBORDINATION.json'))
need(meta.get('ai_chat_pro_role')=='advanced_conversation_surface','AI Chat Pro role drifted')
need(meta.get('legacy_agents_workflow_authority')=='subordinate_interaction_only','workflow authority declaration missing')
need(meta.get('consequential_execution_path')=='workforce_governance_command_bus','consequential execution path drifted')
ext=json.loads(text('extension.json')); need(ext.get('version')=='4.4','AI Chat Pro version must be 4.4')
if errors:
 print('TITAN_AI_CHAT_PRO_PASS6: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_AI_CHAT_PRO_PASS6: PASS')
