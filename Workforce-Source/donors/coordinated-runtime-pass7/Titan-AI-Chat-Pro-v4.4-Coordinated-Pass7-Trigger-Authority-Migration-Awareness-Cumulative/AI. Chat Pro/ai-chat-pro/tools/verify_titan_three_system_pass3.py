#!/usr/bin/env python3
from __future__ import annotations
import hashlib,json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
errors=[]
def need(cond,msg):
    if not cond: errors.append(msg)
contract=json.loads((ROOT/'docs/TITAN-THREE-SYSTEM-PASS03-AGENT-RUNTIME-CONTRACT.json').read_text())
need(contract.get('plan_id')=='6bb234ac-d390-4a3f-8be2-666f5dec8a81','PLAN_ID mismatch')
need(contract.get('pass')==3,'pass mismatch')
need(contract.get('protocol')=='titan.agent-runtime/1','protocol mismatch')
need(json.loads((ROOT/'extension.json').read_text()).get('version')=='4.4','AI Chat Pro version must be 4.4')
for rel in ['System/Runtime/AgentRuntimeProtocol.php','docs/titan-agent-runtime-v1.schema.json']:
    need((ROOT/rel).is_file(),f'missing {rel}')
protocol=(ROOT/'System/Runtime/AgentRuntimeProtocol.php').read_text()
need("VERSION = 'titan.agent-runtime/1'" in protocol,'protocol constant missing')
need('runtime envelope company boundary mismatch' in protocol,'cross-company envelope rejection missing')
need('cannot accept Agent Runtime business execution claims' in protocol,'execution-claim rejection missing')
provider=(ROOT/'System/AIChatProServiceProvider.php').read_text()
need('titan.ai-chat-pro.agent-runtime-protocol/1' in provider,'surface protocol descriptor missing')
need("'execution_authority' => 'none'" in provider,'AI Chat Pro must advertise no execution authority')
schema=(ROOT/'docs/titan-agent-runtime-v1.schema.json').read_bytes()
need(hashlib.sha256(schema).hexdigest()==contract.get('protocol_schema_sha256'),'schema hash mismatch')
# Direct tool interception is intentionally deferred to Pass 12; do not claim completion early.
connector=(ROOT/'System/Connectors/ConnectorToolService.php').read_text()
need('handleToolCall' in connector,'existing connector tool path disappeared before interception pass')
if errors:
    print('TITAN_THREE_SYSTEM_PASS3_CHAT_PRO: FAIL')
    for e in errors: print('ERROR:',e)
    sys.exit(1)
print('TITAN_THREE_SYSTEM_PASS3_CHAT_PRO: PASS')
