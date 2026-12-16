import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyQuote,quotePayload,multilineQuotePayload,taxBasisPoints,quoteActions,quotePath,jobTitle,quoteMoney} from '../../client/src/lib/business-quote-form.ts';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const fields={...emptyQuote(),clientId:A,serviceId:B,duration:'90',taxPercent:'10.01',notes:' Clean '};
test('explicit tax uses integer basis points and rejects missing or invalid rates',()=>{
 assert.equal(taxBasisPoints('10.01'),1001);assert.equal(taxBasisPoints('0'),0);
 for(const v of ['','-1','100.01','1e1','0.001'])assert.throws(()=>taxBasisPoints(v));
});
test('quote payload contains only validated input and a stable retry key',()=>{
 const f={...fields,companyId:B,totalCents:1,rateCents:2};
 const p=quotePayload(f,'retry_1',0);
 assert.deepEqual(p,{clientId:A,propertyId:null,serviceId:B,durationMinutes:90,taxRateBps:1001,creationKey:'retry_1',notes:'Clean',expiresAt:null});
 assert.deepEqual(quotePayload(f,'retry_1',1),p);
 for(const key of ['','booking_reserved','bad/key'])assert.throws(()=>quotePayload(f,key));
 assert.throws(()=>quotePayload({...f,propertyId:'bad'},'retry_1'));
 assert.throws(()=>quotePayload({...f,duration:'4'},'retry_1'));
});
test('expiry is converted to a fixed ISO timestamp and must be future',()=>{
 assert.equal(quotePayload({...fields,expiresAt:'2030-01-01T12:00:00Z'},'key',0).expiresAt,'2030-01-01T12:00:00.000Z');
 assert.throws(()=>quotePayload({...fields,expiresAt:'2000-01-01T12:00:00Z'},'key',Date.parse('2026-01-01')));
});
test('only server-supported lifecycle transitions are presented',()=>{
 assert.deepEqual(quoteActions({status:'draft',expiresAt:null},0),['sent']);
 assert.deepEqual(quoteActions({status:'sent',expiresAt:null},0),['approved','declined']);
 assert.deepEqual(quoteActions({status:'sent',expiresAt:'1970-01-01T00:00:01Z'},1000),['expired']);
 assert.deepEqual(quoteActions({status:'approved',expiresAt:null}),[]);
 assert.deepEqual(quoteActions({status:'draft',expiresAt:'invalid'}),[]);
 assert.equal(quotePath(A,'job'),'/api/desk/business/quotes/'+A+'/job');assert.throws(()=>quotePath('../job','job'));
 assert.equal(jobTitle(' Clean '),'Clean');assert.throws(()=>jobTitle(' '));
});
test('quote totals use the full server-supported integer range',()=>{
 assert.equal(quoteMoney(2147483647,'AUD'),'AUD 21474836.47');
 assert.equal(quoteMoney(0,'AUD'),'AUD 0.00');
 assert.equal(quoteMoney(1,null),'Amount unavailable');
 assert.equal(quoteMoney(-1,'AUD'),'Amount unavailable');
});

test('multi-line quote sends only explicit inputs, keeps retry key and rejects duplicate IDs',()=>{
 const lines=[{id:A,serviceId:B,duration:'60',quantity:'2',discountPercent:'10',taxPercent:'10.01',rateCents:1},{id:B,serviceId:B,duration:'90',quantity:'1',discountPercent:'0',taxPercent:'0'}];
 const p=multilineQuotePayload(fields,lines,'5.25','multi_1',0);
 assert.deepEqual(p,{clientId:A,propertyId:null,creationKey:'multi_1',notes:'Clean',expiresAt:null,discountBps:525,lines:[{id:A,serviceId:B,durationMinutes:60,quantity:2,discountBps:1000,taxBps:1001},{id:B,serviceId:B,durationMinutes:90,quantity:1,discountBps:0,taxBps:0}]});
 assert.deepEqual(multilineQuotePayload(fields,lines,'5.25','multi_1',1),p);
 for(const bad of [[],[lines[0],lines[0]],[{...lines[0],quantity:'0'}],[{...lines[0],taxPercent:''}]])assert.throws(()=>multilineQuotePayload(fields,bad,'5','multi_1'));
});
