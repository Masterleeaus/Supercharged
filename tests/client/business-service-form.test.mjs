import test from 'node:test';
import assert from 'node:assert/strict';
import {rateToCents,rateText,servicePath,servicePayload,emptyService,serviceFields} from '../../client/src/lib/business-service-form.ts';
test('exact minor-unit pricing without floating rounding',()=>{
 assert.equal(rateToCents('10.01'),1001);
 assert.equal(rateToCents('0.1'),10);
 assert.equal(rateToCents('1000000.00'),100000000);
 assert.equal(rateText(1001),'10.01');
 for(const v of ['-1','1e2','1.001','1000000.01','NaN',''])assert.throws(()=>rateToCents(v));
});
test('payload is whitelisted with explicit currency and optimistic version',()=>{
 const f={...emptyService(),name:' Clean ',rate:'85.25',currency:'aud',companyId:'forged'};
 assert.deepEqual(servicePayload(f,3),{name:'Clean',description:null,pricingMode:'fixed',rateCents:8525,currency:'AUD',durationMinutes:60,active:true,expectedVersion:3});
 assert.throws(()=>servicePayload({...f,currency:''}));
 assert.throws(()=>servicePayload({...f,duration:'4'}));
 assert.throws(()=>servicePayload(f,0));
});
test('archived service can be reactivated using original version',()=>{
 const s={id:'11111111-1111-4111-8111-111111111111',companyId:'22222222-2222-4222-8222-222222222222',name:'Clean',description:null,pricingMode:'hourly',rateCents:1001,currency:'AUD',durationMinutes:90,active:false,version:8};
 assert.equal(servicePayload({...serviceFields(s),active:true},s.version).expectedVersion,8);
 assert.equal(servicePath(s.id),'/api/desk/business/services/'+s.id);
 assert.throws(()=>servicePath('../quotes'));
});
