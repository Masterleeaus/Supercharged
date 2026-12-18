#!/usr/bin/env python3
import json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; errors=[]
def need(c,m):
    if not c: errors.append(m)
def text(rel): return (ROOT/rel).read_text(encoding='utf-8')
for rel in ['System/Runtime/RuntimeProfile.php','System/Runtime/Services/RuntimeProfileResolver.php','System/Runtime/Contracts/RuntimeRequest.php','docs/TITAN-FOUR-SYSTEM-PASS05-RUNTIME-PROFILE-BINDING.json']:
    need((ROOT/rel).is_file(),f'missing {rel}')
request=text('System/Runtime/Contracts/RuntimeRequest.php')
need('requires the Workforce-selected runtime_profile_id' in request,'runtime request must require Workforce-selected runtime_profile_id')
resolver=text('System/Runtime/Services/RuntimeProfileResolver.php')
need('hash_equals($identityProfileId, $declaredProfileId)' in resolver,'runtime profile payload must match identity profile id')
need("?? 'default'" not in resolver and "?: 'default'" not in resolver,'Agent Runtime must not silently select default Workforce profile')
need("$request->metadata['engine']" not in resolver and "$request->metadata['model']" not in resolver,'top-level metadata must not bypass Workforce profile provider/model policy')
profile=text('System/Runtime/RuntimeProfile.php')
for n in ['providerPolicy','modelPolicy','memoryPolicy','channelBehavior','informationalTools','reasoningConfig','fingerprint']:
    need(n in profile,f'RuntimeProfile missing {n}')
runtime=text('System/Runtime/TitanAgentRuntime.php')
need('runtime_profile_fingerprint' in runtime,'runtime response metadata must preserve profile fingerprint')
for forbidden in ['WorkflowEngine','ActionDispatcher','AIAgentActionRegistry','SendMessageAction','GenerateReportAction']:
    need(forbidden not in runtime,f'new runtime must not call legacy authority path {forbidden}')
provider=text('System/AIAgentServiceProvider.php')
for n in ["'runtime_profile_source' => 'titan-ai-workforce'","'runtime_profile_required' => true","'runtime_profile_defaulting' => false"]:
    need(n in provider,'runtime descriptor missing '+n)
need('runtime_profile_id' in request,'runtime request implementation must carry runtime_profile_id')
ext=json.loads(text('extension.json'))
need(ext.get('version')=='1.8','Agent Runtime version must be 1.8')
if errors:
    print('TITAN_AGENT_RUNTIME_PASS5: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_AGENT_RUNTIME_PASS5: PASS')
