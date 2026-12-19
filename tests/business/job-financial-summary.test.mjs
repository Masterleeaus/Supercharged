import test from 'node:test';
import assert from 'node:assert/strict';
import {getJobFinancialSummary,saveJobCosts} from '../../server/modules/business/job-financial-summary.mjs';
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const co=uuid(1),j=uuid(2),clientId=uuid(3),qid=uuid(4),iid=uuid(5);
const costs=(labour=null)=>({labour,materials:0,equipment:0,transport:0,overhead:0,other:0});
const quote={id:qid,clientId,currency:'AUD',subtotalCents:10000,taxCents:1000,totalCents:11000};
const invoice={...quote,id:iid,quoteId:qid,status:'partial',paidCents:4400};
const row=patch=>({companyId:co,id:j,clientId,currency:'AUD',totalCents:11000,quotes:[quote],invoice,receiptTotal:'4400',badReceipt:false,assessment:null,...patch});
function db(responses){const calls=[];return {calls,async query(sql,args){calls.push({sql,args});assert.ok(responses.length);return {rows:responses.shift()};}};}
const load=patch=>getJobFinancialSummary(db([[row(patch)]]),co,j);
test('canonical approved quote, issued invoice and recorded receipts are distinct from unknown costs',async()=>{
 const d=db([[row()]]),s=await getJobFinancialSummary(d,co,j);
 assert.equal(s.soldExTax,10000);assert.equal(s.billedExTax,10000);assert.equal(s.collectedGross,4400);
 assert.equal(s.actualTotal,null);assert.equal(s.estimatedTotal,null);assert.equal(s.grossContribution,null);assert.equal(s.version,0);
 assert.equal(d.calls.length,1);assert.deepEqual(d.calls[0].args,[co,j]);assert.match(d.calls[0].sql,/service_invoice_payments p WHERE p.company_id=j.company_id/);
});
test('all six explicit buckets are needed; cost variance and negative contribution use integer cents',async()=>{
 const assessment={version:3,currency:'AUD',estimated:costs(8000),actual:costs(12000)};
 const s=await load({assessment});assert.equal(s.variance,4000);assert.equal(s.grossContribution,-2000);assert.equal(s.actualTotal,12000);
 const unknown=await load({assessment:{...assessment,actual:costs()}});assert.equal(unknown.actualTotal,null);assert.equal(unknown.variance,null);
 const zero=await load({assessment:{...assessment,actual:costs(0)}});assert.equal(zero.actualTotal,0);assert.equal(zero.grossContribution,10000);
});
test('receipt mismatch, wrong quote or currency and uncertain billing fail closed',async()=>{
 for(const patch of [{receiptTotal:'4399'},{badReceipt:true},{invoice:{...invoice,quoteId:j}},{invoice:{...invoice,currency:'USD'}},{quotes:[quote,quote]}]){
  const s=await load(patch);assert.equal(s.billingReconciliationRequired,true);assert.equal(s.collectedGross,null);assert.equal(s.billedExTax,null);
 }
 const draft=await load({invoice:{...invoice,status:'draft',paidCents:0},receiptTotal:'0'});assert.equal(draft.billedExTax,0);assert.equal(draft.collectedGross,0);
 const absent=await load({invoice:null,receiptTotal:'0'});assert.equal(absent.billedExTax,0);
});
test('currency conflicts preserve unknown costs and foreign job scope is rejected',async()=>{
 const s=await load({assessment:{version:1,currency:'USD',estimated:costs(100),actual:costs(100)}});
 assert.equal(s.costReconciliationRequired,true);assert.equal(s.actualTotal,null);
 assert.equal(await getJobFinancialSummary(db([[]]),co,j),null);
 await assert.rejects(load({companyId:uuid(9)}),/scope mismatch/);
});
test('cost save locks the canonical job then inserts or updates using expected version',async()=>{
 const payload={currency:'AUD',expectedVersion:0,estimated:costs(8000),actual:costs(7000)};
 for(const expectedVersion of [0,2]){
  const d=db([[{currency:'AUD'}],[{version:expectedVersion+1}],[row({assessment:{version:expectedVersion+1,currency:'AUD',estimated:payload.estimated,actual:payload.actual}})]]);
  const s=await saveJobCosts(d,co,j,{...payload,expectedVersion});assert.equal(s.version,expectedVersion+1);assert.equal(s.grossContribution,3000);
  assert.match(d.calls[0].sql,/FOR UPDATE/);assert.deepEqual(d.calls[0].args,[co,j]);
  assert.deepEqual(d.calls[1].args,[co,j,'AUD',expectedVersion,8000,0,0,0,0,0,7000,0,0,0,0,0]);
  assert.match(d.calls[1].sql,expectedVersion===0?/ON CONFLICT.*DO NOTHING/:/AND version=\$4/);
 }
});
test('stale cost version or currency cannot overwrite; invalid cost data never reaches SQL',async()=>{
 const payload={currency:'AUD',expectedVersion:1,estimated:costs(0),actual:costs(0)};
 assert.deepEqual(await saveJobCosts(db([[{currency:'AUD'}],[]]),co,j,payload),{conflict:true});
 assert.deepEqual(await saveJobCosts(db([[{currency:'USD'}]]),co,j,payload),{conflict:true});
 assert.equal(await saveJobCosts(db([[]]),co,j,payload),null);
 for(const actual of [costs(-1),costs(1.5),costs(NaN),{...costs(2147483647),materials:1},{...costs(0),extra:0}]){
  const d=db([]);await assert.rejects(saveJobCosts(d,co,j,{...payload,actual}),TypeError);assert.equal(d.calls.length,0);
 }
});


test('donor-style bucket variance preserves independently known costs and never assumes missing values are zero',async()=>{
 const assessment={version:3,currency:'AUD',estimated:{...costs(8000),materials:1500,equipment:null,transport:900},actual:{...costs(12000),materials:1000,equipment:500,transport:null}};
 const s=await load({assessment});
 assert.deepEqual(s.varianceByBucket,{labour:4000,materials:-500,equipment:null,transport:null,overhead:0,other:0});
 assert.equal(s.variance,null);assert.equal(s.grossContribution,null);
 const missing=await load({assessment:null});
 assert.deepEqual(missing.varianceByBucket,{labour:null,materials:null,equipment:null,transport:null,overhead:null,other:null});
 const conflict=await load({assessment:{...assessment,currency:'USD'}});
 assert.deepEqual(conflict.varianceByBucket,missing.varianceByBucket);
 assert.equal(conflict.costReconciliationRequired,true);
});
