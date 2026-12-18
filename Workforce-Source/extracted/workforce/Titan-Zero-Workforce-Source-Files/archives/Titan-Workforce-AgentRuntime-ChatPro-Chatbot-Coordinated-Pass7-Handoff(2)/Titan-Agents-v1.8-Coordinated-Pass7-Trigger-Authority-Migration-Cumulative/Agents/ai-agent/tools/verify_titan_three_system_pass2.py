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
need(json.loads((ROOT/'extension.json').read_text()).get('version') in {'1.3','1.4','1.5','1.6','1.7','1.8'},'AI Agent version must preserve Pass 2+ compatibility')
for rel in ['System/Runtime/RuntimeIdentity.php','System/Runtime/RuntimeIdentityContext.php','System/Runtime/HasRuntimeIdentity.php','database/migrations/2026_08_21_000001_add_titan_runtime_identity.php','docs/titan-runtime-identity.schema.json']:
    need((ROOT/rel).is_file(),f'missing {rel}')
required=['company_id','user_id','workforce_member_id','workforce_role_id','workforce_task_id','runtime_profile_id','conversation_id','channel_id','source_extension','capability','capability_variant','vertical','workflow_ref','trace_id','correlation_id','causation_id']
schema=json.loads((ROOT/'docs/titan-runtime-identity.schema.json').read_text())
for field in required: need(field in schema.get('properties',{}),f'schema missing {field}')
for model in ['AIAgentWorkflow','AIAgentChannel','AIAgentMemory','AIAgentKnowledgeSource','AIAgentAvatar','AIAgentConversation','AIAgentMessage','AIAgentWorkflowRun']:
    text=(ROOT/f'System/Models/{model}.php').read_text()
    need('use HasRuntimeIdentity;' in text,f'{model} missing company runtime trait')
    need("'company_id'" in text,f'{model} missing company_id')
for policy in (ROOT/'System/Policies').glob('AIAgent*Policy.php'):
    need('company_id' in policy.read_text(),f'{policy.name} missing company authorization check')
need('tenant_company_id' not in ''.join(p.read_text(errors='ignore') for p in ROOT.rglob('*.php')), 'legacy tenant key leaked into Agent Runtime')
if errors:
    print('TITAN_THREE_SYSTEM_PASS2_AGENT_RUNTIME: FAIL')
    for e in errors: print('ERROR:',e)
    sys.exit(1)
print('TITAN_THREE_SYSTEM_PASS2_AGENT_RUNTIME: PASS')
