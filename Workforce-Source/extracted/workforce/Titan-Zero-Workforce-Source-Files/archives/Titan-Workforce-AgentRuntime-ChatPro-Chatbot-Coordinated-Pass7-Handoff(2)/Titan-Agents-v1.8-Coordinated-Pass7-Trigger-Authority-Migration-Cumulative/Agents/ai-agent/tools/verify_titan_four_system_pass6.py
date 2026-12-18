#!/usr/bin/env python3
import json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]; errors=[]
def need(c,m):
    if not c: errors.append(m)
def text(rel):
    p=ROOT/rel
    need(p.is_file(),f'missing {rel}')
    return p.read_text(encoding='utf-8') if p.is_file() else ''
engine=text('System/Engine/WorkflowEngine.php')
executor=text('System/Engine/WorkflowStepExecutor.php')
gateway=text('System/Engine/WorkflowGovernanceProposalGateway.php')
path=text('System/Actions/PathAction.php')
status=text('System/Enums/WorkflowRunStatusEnum.php')
provider=text('System/AIAgentServiceProvider.php')
need('WorkflowStepExecutor $stepExecutor' in engine,'WorkflowEngine must depend on subordinate WorkflowStepExecutor')
need('ActionDispatcher $dispatcher' not in engine,'WorkflowEngine must not directly depend on ActionDispatcher')
need('$action->execute' not in engine,'WorkflowEngine must not directly execute resolved actions')
need('WorkflowRunStatusEnum::AwaitingGovernance' in engine,'workflow runs with proposals must become awaiting_governance')
need("case AwaitingGovernance = 'awaiting_governance'" in status,'workflow run status enum missing awaiting_governance')
for safe in ["'ai_call'", "'generate_report'", "'path'"]:
    need(safe in executor,f'interaction-safe allowlist missing {safe}')
for governed in ["'send_message'", "'memory'", "'workflow'"]:
    need(governed in executor,f'governed action declaration missing {governed}')
need('propose(' in executor,'consequential/unknown steps must be proposed to Workforce')
need('requires_governance' in gateway and 'execution_claimed' in gateway,'proposal gateway must declare governance and no execution claim')
need("'titan.ai-workforce.workflow-proposal/1'" in gateway,'proposal gateway must late-bind to Workforce proposal receiver')
need('WorkflowStepExecutor $stepExecutor' in path,'PathAction must reuse subordinate step executor')
need('ActionDispatcher' not in path,'PathAction must not bypass policy through ActionDispatcher')
need("'workflow_authority' => 'subordinate_interaction_only'" in provider,'runtime descriptor missing subordinate workflow authority')
need("'business_completion_authority' => false" in provider,'runtime descriptor must deny business completion authority')
ext=json.loads(text('extension.json'))
need(ext.get('version')=='1.8','Agent Runtime version must be 1.8')
if errors:
    print('TITAN_AGENT_RUNTIME_PASS6: FAIL'); [print('ERROR:',e) for e in errors]; sys.exit(1)
print('TITAN_AGENT_RUNTIME_PASS6: PASS')
