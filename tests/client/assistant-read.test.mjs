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

test('model drafts remain clearly distinct from verified counts and reject malformed output',()=>{
  assert.deepEqual(parseAssistantRead({data:{kind:'draft',text:'Please confirm your booking.'}}),{kind:'draft',text:'Please confirm your booking.'});
  for(const data of [{kind:'draft',text:''},{kind:'draft',text:' '},{kind:'draft',text:42},{kind:'draft',text:'x'.repeat(16385)},{kind:'draft',text:'x',source:'clients'}]) assert.throws(()=>parseAssistantRead({data}),/unavailable/);
});

test('pasted multiline drafting text keeps its internal newlines',()=>{
  const text = 'Sales team: draft a short follow-up.\nMention Friday.';
  assert.deepEqual(assistantQuestion(' ' + text + ' '), { text });
});

test('business overview and AI suggestions remain distinct and reject invalid aggregates',()=>{
 const overview={kind:'overview',customers:3,jobs:2,overdueInvoices:1};
 assert.deepEqual(parseAssistantRead({data:overview}),overview);
 assert.deepEqual(parseAssistantRead({data:{kind:'review',overview,text:'Review unpaid invoices.'}}),{kind:'review',overview,text:'Review unpaid invoices.'});
 for(const data of [{...overview,jobs:-1},{...overview,customers:'3'},{...overview,actorId:'x'},{kind:'review',overview:{...overview,jobs:1.5},text:'x'},{kind:'review',overview,text:' '}])assert.throws(()=>parseAssistantRead({data}),/unavailable/);
});
