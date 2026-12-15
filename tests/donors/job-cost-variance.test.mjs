import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { projectVariance } from './support/job-cost-variance.mjs';
const scope = {company:'c1',job:'j1',jobRevision:3,currency:'AUD',basis:'ex-tax'};
const trusted = {...scope,quoteId:'q1',quoteOption:'standard',quoteVersion:2};
const keys = ['labour','materials','equipment','transport','overhead','other'];
const amounts = (labour=0, materials=0) => ({labour,materials,equipment:0,transport:0,overhead:0,other:0});
const cost = (id, bucket='labour', amount=1000) => ({...scope,id,bucket,kind:'amount',amount,minutes:null,rate:null,status:'posted'});
const time = {...cost('time'),kind:'time',amount:null,minutes:90,rate:4000};
const change = (id, status='approved', allowanceDelta=300, soldDelta=500) => ({...scope,id,quote:'q1',quoteVersion:2,quoteOption:'standard',bucket:'materials',status,allowanceDelta,soldDelta});
const invoice = {...scope,id:'i1',quoteId:'q1',status:'partial',subtotalCents:20000,taxCents:2000,totalCents:22000,paidCents:12000};
const receipt = {...scope,id:'p1',invoice:'i1',status:'settled',amountGross:12000};
const fixture = () => ({quote:{...scope,id:'q1',option:'standard',version:2,status:'approved',pricingMode:'fixed',sold:20000},estimated:amounts(5000,1000),allowances:amounts(6000,1000),actualComplete:[...keys],costs:[time,cost('m1','materials',1400),cost('t1','transport',200),cost('o1','overhead',100)],variations:[],variationsComplete:true,billingComplete:true,invoices:[invoice],receipts:[receipt]});
const run = (patch={}) => projectVariance(trusted,{...fixture(),...patch});
const mat = out => out.allowanceReview.find(r=>r.bucket==='materials');
test('fixed rate still incurs labour and separates sold, billed, collected and actual costs',()=>{
  const x=run(); assert.deepEqual([x.sold,x.billedExTax,x.collectedGross,x.estimatedTotal,x.actualTotal,x.variance,x.grossContribution],[20000,20000,12000,6000,7700,1700,12300]);
  assert.equal(x.actual.labour,6000); assert.equal(x.actual.transport,200); assert.equal(x.actual.overhead,100);
  assert.deepEqual(mat(x),{bucket:'materials',covered:1000,excess:400,uncovered:400,review:'propose-scope-review'});
});
test('hourly sold amount does not become internal wage rate; half-up time rounding',()=>{
  const q={...fixture().quote,pricingMode:'hourly',sold:30000}; const x=run({quote:q,costs:[{...time,minutes:1,rate:30}]});
  assert.equal(x.actualTotal,1); assert.equal(x.grossContribution,29999);
});
test('unknown cost coverage stays unknown, observed cost is not a total; zero is explicit',()=>{
  const x=run({actualComplete:keys.filter(k=>k!=='labour')}); assert.equal(x.actual.labour,null); assert.equal(x.actualTotal,null); assert.equal(x.variance,null); assert.equal(x.grossContribution,null);
  assert.equal(run({costs:[]}).actualTotal,0); assert.equal(run({estimated:amounts(null,100)}).variance,null);
});
test('approved variations add once, draft covers only linked excess, cancelled ignored',()=>{
  const a=change('v1');const d=change('v2','draft',100,900); const x=run({variations:[a,{...a},d,change('v3','cancelled',10000,10000)]});
  assert.equal(x.sold,20500);assert.deepEqual(mat(x),{bucket:'materials',covered:1300,excess:100,uncovered:0,review:'none'});
  assert.equal(mat(run({variations:[change('partial','draft',100,0)]})).uncovered,300);
  assert.equal(run({variationsComplete:false}).sold,null); assert.equal(mat(run({variationsComplete:false})).review,'unknown');
});
test('duplicate cost/receipt IDs counted once; conflicting duplicate fails',()=>{
  assert.equal(run({costs:[time,{...time}]}).actualTotal,6000); assert.equal(run({receipts:[receipt,{...receipt}]}).collectedGross,12000);
  for(const patch of [{costs:[time,{...time,rate:1}]},{receipts:[receipt,{...receipt,amountGross:100}]},{variations:[change('a'),change('a','draft')]}]) assert.throws(()=>run(patch),/conflicting-id/);
});
test('foreign tenant, mixed currency/basis, stale job and quote revisions rejected',()=>{
  for(const patch of [{costs:[{...time,company:'c2'}]},{costs:[{...time,currency:'USD'}]},{costs:[{...time,basis:'inc-tax'}]},{receipts:[{...receipt,jobRevision:2}]},{variations:[{...change('v'),quoteVersion:1}]}]) assert.throws(()=>run(patch),/scope-or-revision|variation/);
  assert.throws(()=>run({quote:{...fixture().quote,status:'cancelled'}}),/quote/);
});
test('billing evidence separate and uncertain/incomplete totals stay unknown',()=>{
  assert.equal(run({billingComplete:false}).billedExTax,null); assert.equal(run({receipts:[{...receipt,status:'uncertain'}]}).collectedGross,null);
  assert.equal(run({invoices:[{...invoice,status:'sent',paidCents:0}],receipts:[{...receipt,status:'pending'}]}).collectedGross,0);
  assert.throws(()=>run({receipts:[{...receipt,invoice:'missing'}]}),/receipt/);
  assert.throws(()=>run({receipts:[{...receipt,amountGross:22001}]}),/overpayment/);
});
test('invalid numeric and malformed projections fail closed',()=>{
  for(const value of [-1,NaN,Infinity,1.1,'100',2147483648]) assert.throws(()=>run({costs:[cost('bad','materials',value)]}),/amount/);
  assert.throws(()=>run({costs:[cost('a','materials',2147483647),cost('b','materials',1)]}),/amount/);
  assert.throws(()=>run({costs:[{...time,status:'pending'}]}),/cost/);
  const arr=[time];arr[Symbol.iterator]=function*(){};assert.throws(()=>run({costs:arr}),/array/);
  assert.throws(()=>run({quote:{...fixture().quote,get sold(){throw Error('getter executed');}}}),/shape/);
});
test('zero revenue, negative contribution, no mutation',()=>{
  const f=fixture();f.quote.sold=0;const before=JSON.stringify(f); const x=projectVariance(trusted,f); assert.equal(x.grossContribution,-7700);assert.equal(JSON.stringify(f),before);
});
test('10k deterministic evaluations, no writes or model dependency',t=>{
  const f=fixture(), expected=projectVariance(trusted,f), start=performance.now();for(let i=0;i<10000;i++) assert.deepEqual(projectVariance(trusted,f),expected);
  t.diagnostic(`10000 evaluations: ${(performance.now()-start).toFixed(2)} ms including assertions`);
});

test('approved quote, option and version must match trusted job selection',()=>{
  for(const patch of [{id:'q2'},{option:'premium'},{version:3}]) assert.throws(()=>run({quote:{...fixture().quote,...patch}}),/quote-scope/);
  assert.throws(()=>run({variations:[{...change('v'),quoteOption:'premium'}]}),/variation/);
  assert.throws(()=>run({invoices:[{...invoice,quoteId:'q2'}]}),/quote-scope/);
});
test('canonical invoice states, gross collections and ex-tax billing stay separate',()=>{
  assert.equal(run().billedExTax,20000); assert.equal(run().collectedGross,12000);
  for(const status of ['partial','overdue']) assert.equal(run({invoices:[{...invoice,status}]}).collectedGross,12000);
  assert.equal(run({invoices:[{...invoice,status:'paid',paidCents:22000}],receipts:[{...receipt,amountGross:22000}]}).collectedGross,22000);
  assert.equal(run({invoices:[{...invoice,status:'void',paidCents:0}],receipts:[]}).billedExTax,0);
  assert.throws(()=>run({invoices:[{...invoice,status:'issued'}]}),/invoice-status/);
  assert.throws(()=>run({invoices:[{...invoice,taxCents:1}]}),/invoice-totals/);
  assert.throws(()=>run({receipts:[]}),/receipt-balance-mismatch/);
  assert.throws(()=>run({receipts:[{...receipt,amountGross:11999}]}),/receipt-balance-mismatch/);
});
