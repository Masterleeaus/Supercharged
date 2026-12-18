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
need(json.loads((ROOT/'extension.json').read_text()).get('version')=='1.8','Agent Runtime version must be 1.8')
for rel in [
 'System/Runtime/AgentRuntimeProtocol.php','System/Runtime/Contracts/AgentRuntimeExecutor.php',
 'System/Runtime/Contracts/RuntimeRequest.php','System/Runtime/Contracts/RuntimeResponse.php',
 'System/Runtime/Contracts/RuntimeToolProposal.php','System/Runtime/Contracts/RuntimeFailure.php',
 'docs/titan-agent-runtime-v1.schema.json']:
    need((ROOT/rel).is_file(),f'missing {rel}')
provider=(ROOT/'System/AIAgentServiceProvider.php').read_text()
need('titan.agent-runtime.protocol-descriptor/1' in provider,'runtime protocol descriptor binding missing')
need('TitanAgentRuntime::class' in provider,'Pass 4 runtime implementation not bound')
request=(ROOT/'System/Runtime/Contracts/RuntimeRequest.php').read_text()
need('workforceMemberId' in request and 'workforceTaskId' in request,'request must require Workforce identity')
proposal=(ROOT/'System/Runtime/Contracts/RuntimeToolProposal.php').read_text()
need("'requires_governance' => true" in proposal,'tool proposal must require governance')
need("'execution_claimed' => false" in proposal,'tool proposal must deny execution claim')
response=(ROOT/'System/Runtime/Contracts/RuntimeResponse.php').read_text()
need("'authoritative_business_execution' => false" in response,'runtime response must be non-authoritative')
schema=(ROOT/'docs/titan-agent-runtime-v1.schema.json').read_bytes()
need(hashlib.sha256(schema).hexdigest()==contract.get('protocol_schema_sha256'),'schema hash mismatch')
# Pass 3 must not prematurely remove the legacy engine; Pass 6 handles subordination.
need((ROOT/'System/Engine/WorkflowEngine.php').is_file(),'legacy WorkflowEngine disappeared before subordination pass')
if errors:
    print('TITAN_THREE_SYSTEM_PASS3_AGENT_RUNTIME: FAIL')
    for e in errors: print('ERROR:',e)
    sys.exit(1)
print('TITAN_THREE_SYSTEM_PASS3_AGENT_RUNTIME: PASS')
