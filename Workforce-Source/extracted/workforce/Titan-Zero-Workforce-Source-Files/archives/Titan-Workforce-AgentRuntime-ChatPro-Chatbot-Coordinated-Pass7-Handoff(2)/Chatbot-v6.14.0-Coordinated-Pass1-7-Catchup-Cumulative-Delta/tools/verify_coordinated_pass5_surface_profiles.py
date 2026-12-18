#!/usr/bin/env python3
import json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; errors=[]
def need(c,m):
    if not c: errors.append(m)
def text(r): return (ROOT/r).read_text(encoding='utf-8')
for rel in ['System/Contracts/ChatbotSurfaceProfileResolver.php','System/Services/ChatbotSurfaceProfileService.php','System/ValueObjects/ChatbotSurfaceProfile.php','TITAN-COORDINATED-UPGRADE/TITAN-FOUR-SYSTEM-PASS05-RUNTIME-PROFILE-BINDING.json']:
    need((ROOT/rel).is_file(),f'missing {rel}')
config=text('config/chatbot.php')
for n in ["'profile_id' => 'titan-hub'","'profile_id' => 'titan-bos'","'profile_id' => 'titan-go'","'runtime_profile_binding' => 'workforce-selected'"]:
    need(n in config,'surface config missing '+n)
profile=text('System/ValueObjects/ChatbotSurfaceProfile.php')
for n in ["'runtime_profile_id' => null","'runtime_profile_binding' => 'workforce-selected'","'execution_authority' => 'none'"]:
    need(n in profile,'surface profile must remain non-authoritative: '+n)
service=text('System/Services/ChatbotSurfaceProfileService.php')
for n in ['forChatbot','companyId','workforce_route','Unknown Titan Chatbot surface audience']:
    need(n in service,'surface resolver missing '+n)
provider=text('System/ChatbotServiceProvider.php')
need("'titan.chatbot.surface-profile/1'" in provider,'stable Chatbot surface profile alias missing')
identity=text('System/Services/ChatbotRuntimeIdentityService.php')
need('runtimeProfileId: null' in identity,'Chatbot must not fabricate Workforce employee runtime_profile_id')
discovery=text('System/Services/AgentRuntimeDiscoveryService.php')
need('->execute(' not in discovery and '->stream(' not in discovery,'Pass 5 Chatbot discovery must still not invoke Agent Runtime')
need((ROOT/'schemas/titan-agent-runtime-v1.schema.json').is_file(),'stable Agent Runtime v1 schema missing')
if errors:
    print('CHATBOT_COORDINATED_PASS5: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('CHATBOT_COORDINATED_PASS5: PASS')
