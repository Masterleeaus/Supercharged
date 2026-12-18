#!/usr/bin/env python3
from __future__ import annotations
import json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
errors=[]
def need(cond,msg):
    if not cond: errors.append(msg)
contract=json.loads((ROOT/'docs/TITAN-THREE-SYSTEM-PASS02-RUNTIME-IDENTITY.json').read_text())
need(contract.get('plan_id')=='6bb234ac-d390-4a3f-8be2-666f5dec8a81','PLAN_ID mismatch')
need(contract.get('pass')==2,'pass mismatch')
need(json.loads((ROOT/'extension.json').read_text()).get('version') in {'3.9','4.0','4.1','4.2','4.3','4.4'},'AI Chat Pro version must preserve Pass 2+ compatibility')
for rel in ['System/Runtime/RuntimeIdentity.php','System/Runtime/RuntimeContextStore.php','System/Models/AIChatProRuntimeContext.php','database/migrations/2026_08_21_000001_add_titan_runtime_identity.php','docs/titan-runtime-identity.schema.json']:
    need((ROOT/rel).is_file(),f'missing {rel}')
migration=(ROOT/'database/migrations/2026_08_21_000001_add_titan_runtime_identity.php').read_text()
need('ext_ai_chat_pro_runtime_contexts' in migration,'runtime sidecar table missing')
need("users', 'company_id'" in migration or "users', 'company_id'" in migration,'legacy chat backfill must derive from users.company_id')
model=(ROOT/'System/Connectors/Models/AIChatProConnector.php').read_text()
need("'company_id'" in model,'connector missing company_id')
policy=(ROOT/'System/Connectors/Policies/AIChatProConnectorPolicy.php').read_text()
need('company_id' in policy,'connector policy missing company boundary')
controller=(ROOT/'System/Http/Controllers/AIChatProController.php').read_text()
need('ext_ai_chat_pro_runtime_contexts' in controller,'chat list is not runtime-context scoped')
provider=(ROOT/'System/AIChatProServiceProvider.php').read_text()
need('UserOpenaiChat::created' in provider,'host-created chats are not bound to runtime context')
if errors:
    print('TITAN_THREE_SYSTEM_PASS2_CHAT_PRO: FAIL')
    for e in errors: print('ERROR:',e)
    sys.exit(1)
print('TITAN_THREE_SYSTEM_PASS2_CHAT_PRO: PASS')
