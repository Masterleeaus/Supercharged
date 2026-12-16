import test from 'node:test';
import assert from 'node:assert/strict';
import {assistantQuestion,parseAssistantRead} from '../../client/src/lib/assistant-read.ts';

test('question contains only bounded nonempty text',()=>{
  assert.deepEqual(assistantQuestion('  count customers  '),{text:'count customers'});
  for(const text of ['', ' ', 'x'.repeat(257)]) assert.throws(()=>assistantQuestion(text),/question/);
});
test('verified count is rendered as a factual answer, including zero and singular',()=>{
  for(const [source,count,text] of [['clients',0,'Your company has 0 customers.'],['work_orders',1,'Your company has 1 job.'],['service_invoices',3,'Your company has 3 overdue invoices.']]) {
    assert.deepEqual(parseAssistantRead({data:{kind:'answer',source,count,text:'untrusted text'}}),{kind:'answer',source,text});
  }
});
test('unsupported is distinct from unavailable or malformed data',()=>{
  assert.deepEqual(parseAssistantRead({data:{kind:'unsupported'}}),{kind:'unsupported'});
  for(const data of [null,{kind:'unavailable'},{kind:'unsupported',count:0},...[-1,1.5,'2',Infinity,Number.MAX_SAFE_INTEGER+1].map(count=>({kind:'answer',source:'clients',count,text:'x'})),{kind:'answer',source:'__proto__',count:1,text:'x'}]) {
    assert.throws(()=>parseAssistantRead({data}),/unavailable/);
  }
});
test('an AI draft is shown as its own kind, bounded and never as a verified answer',()=>{
  assert.deepEqual(parseAssistantRead({data:{kind:'draft',text:'Here is a draft.'}}),{kind:'draft',text:'Here is a draft.'});
  for(const data of [{kind:'draft'},{kind:'draft',text:''},{kind:'draft',text:'  '},{kind:'draft',text:7},{kind:'draft',text:'x'.repeat(4001)},{kind:'draft',text:'ok',count:1},{kind:'draft',text:'ok',source:'clients'}]) {
    assert.throws(()=>parseAssistantRead({data}),/unavailable/);
  }
});
