import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveFieldTokenPolicy,minimizeContext,conservativeInputTokens} from '../../server/workforce/runtime/domain-token-policy.ts';
const scope={companyId:'co-a',runId:'run-1',callId:'call-1',domain:'quotes',action:'draft',field:'description'};
const key=JSON.stringify(['quotes','draft','description']);
const cap={maxInputTokens:500,maxOutputTokens:80,maxTotalTokens:580};
const now=new Date('2026-12-19T00:00:00Z');
const exception={scope,policyRevision:'v1',receiptId:'receipt-1',reason:'complex item',expiresAt:'2026-12-20T00:00:00Z',ceiling:{maxInputTokens:800,maxOutputTokens:120,maxTotalTokens:920}};
test('exact domain field, no default, scoped individual exception',()=>{
 assert.deepEqual(resolveFieldTokenPolicy(scope,{[key]:cap},'v1',null,now),{...cap,revision:'v1'});
 assert.equal(resolveFieldTokenPolicy({...scope,field:'total'},{[key]:cap},'v1',null,now),null);
 assert.equal(resolveFieldTokenPolicy(scope,{[key]:cap},'v1',exception,now).maxOutputTokens,120);
 for(const override of [{scope:{...scope,companyId:'co-b'}},{scope:{...scope,callId:'other'}},{expiresAt:now.toISOString()},{policyRevision:'old'},{receiptId:''},{ceiling:{...cap,maxOutputTokens:2049}}])assert.equal(resolveFieldTokenPolicy(scope,{[key]:cap},'v1',{...exception,...override},now),null);
});
test('required context never truncated; optional fragments only fit whole',()=>{
 const system='rules';const mandatory=['customer request','mandatory safety and approvals'];const minimum=conservativeInputTokens(system,mandatory.join('\n\n'));
 assert.equal(minimizeContext(system,mandatory,['optional'],minimum-1),null);
 assert.equal(minimizeContext(system,mandatory,['a'.repeat(200),'ok'],minimum+4),mandatory.join('\n\n')+'\n\nok');
});
