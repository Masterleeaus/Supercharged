#!/usr/bin/env python3
import json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; errors=[]
def need(c,m):
    if not c: errors.append(m)
def text(r): return (ROOT/r).read_text(encoding='utf-8')
for rel in ['System/Runtime/ConversationSurfaceProfile.php','docs/TITAN-FOUR-SYSTEM-PASS05-RUNTIME-PROFILE-BINDING.json']:
    need((ROOT/rel).is_file(),f'missing {rel}')
surface=text('System/Runtime/ConversationSurfaceProfile.php')
for n in ["ID = 'ai-chat-pro-advanced'","'primary_ui' => false","'runtime_profile_id' => null","'runtime_profile_binding' => 'workforce-selected'","'execution_authority' => 'none'"]:
    need(n in surface,'advanced surface profile missing '+n)
provider=text('System/AIChatProServiceProvider.php')
need("'titan.ai-chat-pro.surface-profile/1'" in provider,'stable advanced surface profile binding missing')
need("'surface_profile_id' => ConversationSurfaceProfile::ID" in provider,'runtime protocol descriptor must identify advanced surface')
need("'runtime_profile_binding' => 'workforce-selected'" in provider,'AI Chat Pro must not select employee runtime profile')
need((ROOT/'docs/titan-agent-runtime-v1.schema.json').is_file(),'stable Agent Runtime v1 schema missing')
ext=json.loads(text('extension.json')); need(ext.get('version')=='4.4','AI Chat Pro version must be 4.4')
if errors:
    print('TITAN_AI_CHAT_PRO_PASS5: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_AI_CHAT_PRO_PASS5: PASS')
