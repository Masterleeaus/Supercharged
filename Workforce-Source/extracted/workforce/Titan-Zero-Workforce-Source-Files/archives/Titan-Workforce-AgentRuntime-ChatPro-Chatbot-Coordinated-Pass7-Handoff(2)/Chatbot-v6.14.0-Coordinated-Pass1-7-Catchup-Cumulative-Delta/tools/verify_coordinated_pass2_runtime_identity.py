#!/usr/bin/env python3
from pathlib import Path
import json,sys
R=Path(__file__).resolve().parents[1]; e=[]
def need(p,*ss):
 q=R/p
 if not q.exists():e.append(f'{p}: missing');return''
 t=q.read_text(errors='replace')
 for s in ss:
  if s not in t:e.append(f'{p}: missing {s!r}')
 return t
need('System/ValueObjects/ChatbotRuntimeIdentity.php','company_id','workforce_member_id','workforce_task_id','runtime_profile_id','trace_id','correlation_id','causation_id')
need('System/Services/ChatbotRuntimeIdentityService.php','Cross-company','sourceExtension: \'chatbot\'','workforceMemberId: null','workforceTaskId: null')
need('System/ChatbotServiceProvider.php','ChatbotRuntimeIdentityResolver::class','ChatbotRuntimeIdentityService::class')
s=json.loads((R/'schemas/titan-runtime-identity.schema.json').read_text())
if s.get('required')!=['company_id']:e.append('identity schema required drift')
if e:
 print('CHATBOT_COORD_PASS2: FAIL');[print(' -',x) for x in e];sys.exit(1)
print('CHATBOT_COORD_PASS2: PASS')
