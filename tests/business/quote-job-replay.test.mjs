import test from 'node:test';
import assert from 'node:assert/strict';
import {createJobFromApprovedQuote} from '../../server/modules/business/quote-job-store.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const A=id(1),Q=id(2),J=id(3),C=id(4),P=id(5);
const quote=(more={})=>({id:Q,client_id:C,property_id:P,work_order_id:J,status:'approved',subtotal_cents:10000,tax_cents:1000,total_cents:11000,currency:'AUD',...more});
function db(responses){const calls=[];return {calls,async query(sql,args){calls.push({sql,args});assert.ok(responses.length,'Unexpected query');return {rows:responses.shift()};}};}
test('existing linked job requires exact tenant and commercial evidence, without rewriting it',async()=>{
 const c=db([[quote()],[{id:J}]]);
 assert.deepEqual(await createJobFromApprovedQuote(c,A,Q,'New title'),{id:J,created:false});
 assert.equal(c.calls.length,2);
 assert.match(c.calls[0].sql,/FOR UPDATE/);
 assert.match(c.calls[1].sql,/company_id=\$1.*id=\$2.*client_id=\$3.*property_id IS NOT DISTINCT FROM \$4::uuid.*total_cents=\$5.*currency=\$6.*FOR SHARE/);
 assert.deepEqual(c.calls[1].args,[A,J,C,P,11000,'AUD']);
 assert.ok(c.calls.every(x=>x.sql.startsWith('SELECT')));
});
test('missing or contradictory job evidence fails closed without creating another job',async()=>{
 for(const evidence of [[],[{id:id(9)}]]){
  const c=db([[quote()],evidence]);
  await assert.rejects(createJobFromApprovedQuote(c,A,Q,'Clean'),/verified totals and currency/);
  assert.equal(c.calls.length,2);
  assert.ok(c.calls.every(x=>x.sql.startsWith('SELECT')));
 }
});
test('invalid quote totals or currency cannot acknowledge existing job or create a new one',async()=>{
 for(const bad of [{total_cents:11001},{subtotal_cents:2147483647,tax_cents:1,total_cents:2147483648},{tax_cents:-1},{currency:null},{currency:'aud'}]){
  for(const work_order_id of [J,null]){
   const c=db([[quote({...bad,work_order_id})]]);
   await assert.rejects(createJobFromApprovedQuote(c,A,Q,'Clean'),/verified totals and currency/);
   assert.equal(c.calls.length,1);
  }
 }
});
test('valid unlinked quote still creates and links a single job',async()=>{
 const c=db([[quote({work_order_id:null})],[{id:J}],[{id:Q}]]);
 assert.deepEqual(await createJobFromApprovedQuote(c,A,Q,' Clean '),{id:J,created:true});
 assert.deepEqual(c.calls[1].args,[A,C,P,'Clean',11000,'AUD']);
 assert.deepEqual(c.calls[2].args,[A,Q,J]);
});
