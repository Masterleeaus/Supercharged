import test from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {assessInvoiceCorrection} from './support/invoice-correction-evidence.mjs';
const scope = {companyId:'co',invoiceId:'inv',revision:3,currency:'AUD'};
const context = {...scope,actorId:'actor',reviewTools:['draft_cancel','void','reminder_review']};
const receipt = (changes = {}) => ({...scope,receiptId:'r',sourceRef:'source',status:'settled',amountMinor:4000,...changes});
const credit = (changes = {}) => ({...scope,creditId:'c',status:'approved',amountMinor:2000,...changes});
const invoice = (changes = {}) => ({...scope,status:'partial',totalMinor:10000,paidMinor:4000,disputeOpen:false,...changes});
const request = (action, changes = {}) => ({...scope,actorId:'actor',action,reasonCode:'review',creditMinor:null,replacementQuoteId:null,replacementVersion:null,replacementMinor:null,...changes});
const fixture = (changes = {}) => ({invoice:invoice(),receipts:[receipt()],credits:[],ledgerComplete:true,creditsComplete:true,replacement:null,request:null,...changes});
const run = (changes = {}, ctx = context) => assessInvoiceCorrection(ctx,fixture(changes));
const unpaid = {invoice:invoice({status:'sent',paidMinor:0}),receipts:[]};
test('duplicate receipt never increments canonical or observed balance twice',()=>{
  const x=run({receipts:[receipt(),receipt()]});
  assert.equal(x.status,'observed');assert.equal(x.balance.canonicalPaidMinor,4000);assert.equal(x.balance.canonicalOutstandingMinor,6000);assert.equal(x.balance.observedSettledMinor,4000);assert.equal(x.classifications[1].status,'duplicate');
});
for(const [name,changes] of [
  ['same receipt altered amount',{amountMinor:2000}],['same receipt altered source',{sourceRef:'other'}],['same receipt altered state',{status:'pending'}],['same source new receipt',{receiptId:'r2'}],
]) test(name,()=>{const x=run({receipts:[receipt(),receipt(changes)]});assert.equal(x.status,'reconcile');assert.equal(x.balance.observedSettledMinor,null);});
for(const [name,changes] of [['foreign company',{companyId:'other'}],['different invoice',{invoiceId:'other'}],['different currency',{currency:'USD'}],['stale revision',{revision:2}]]) test(name,()=>assert.throws(()=>run({receipts:[receipt(changes)]}),/scope-or-revision/));
for(const status of ['pending','uncertain']) test(`${status} receipt blocks review`,()=>{const x=run({receipts:[receipt(),receipt({receiptId:'r2',sourceRef:'s2',status})],request:request('void')});assert.equal(x.status,'reconcile');assert.equal(x.proposal,null);});
test('failed receipt does not accumulate; missing ledger or settled mismatch reconciles',()=>{
  assert.equal(run({receipts:[receipt(),receipt({receiptId:'r2',sourceRef:'s2',status:'failed'})]}).status,'observed');
  assert.equal(run({ledgerComplete:false}).status,'reconcile');assert.equal(run({receipts:[]}).balance.canonicalPaidMinor,4000);assert.equal(run({receipts:[]}).status,'reconcile');
});
test('paid and partial invoices cannot be voided',()=>{
  assert.equal(run({request:request('void')}).reason,'not-voidable');
  assert.equal(run({invoice:invoice({status:'paid',paidMinor:10000}),receipts:[receipt({amountMinor:10000})],request:request('void')}).reason,'not-voidable');
});
test('unpaid void and draft cancellation are proposals only with canonical recheck',()=>{
  const x=run({...unpaid,request:request('void')});assert.equal(x.status,'review');assert.equal(x.proposal.requiresApproval,true);assert.equal(x.requiresCanonicalRecheck,true);
  assert.equal(run({...unpaid,invoice:invoice({status:'draft',paidMinor:0}),request:request('draft_cancel')}).status,'review');
  assert.equal(run({...unpaid,request:request('draft_cancel')}).reason,'not-draft');
});
test('missing tool, forged approval and wrong actor fail closed',()=>{
  assert.equal(run({...unpaid,request:request('void')},{...context,reviewTools:[]}).reason,'missing-review-tool');
  assert.throws(()=>run({...unpaid,request:{...request('void'),approved:true}}),/shape/);
  assert.throws(()=>run({...unpaid,request:request('void',{actorId:'other'})}),/request/);
  assert.throws(()=>run({...unpaid,request:request('void',{revision:2})}),/scope-or-revision/);
});
test('approved and pending credit reservations are capped and deduplicated',()=>{
  const credits=[credit(),credit(),credit({creditId:'p',status:'pending',amountMinor:3000})];
  const x=run({credits,request:request('credit_note',{creditMinor:5001})});assert.equal(x.balance.creditAvailableMinor,5000);assert.equal(x.reason,'amount-exceeds-eligible');
  assert.equal(run({credits,request:request('credit_note',{creditMinor:5000})}).reason,'unsupported-action');
  assert.equal(run({credits:[credit({amountMinor:11000})]}).reason,'credit-evidence');
  assert.equal(run({credits:[credit(),credit({amountMinor:3000})]}).reason,'credit-evidence');
  assert.equal(run({creditsComplete:false}).reason,'credit-evidence');
});
test('credit race recheck; existing credit prevents void',()=>{
  const r=request('credit_note',{creditMinor:9000});assert.equal(run({request:r}).reason,'unsupported-action');
  assert.equal(run({credits:[credit()],request:r}).reason,'amount-exceeds-eligible');
  assert.equal(run({...unpaid,credits:[credit()],request:request('void')}).reason,'existing-credit-review');
});
test('replacement must match canonical projected quote evidence; no reissue or refund',()=>{
  const replacement={...scope,quoteId:'q',quoteVersion:1,totalMinor:7000};
  const r=request('reissue',{replacementQuoteId:'q',replacementVersion:1,replacementMinor:7000});
  assert.equal(run({replacement,request:r}).reason,'unsupported-action');
  assert.equal(run({replacement,request:{...r,replacementMinor:7001}}).reason,'replacement-evidence-mismatch');
  assert.equal(run({replacement,request:{...r,replacementVersion:2}}).reason,'replacement-evidence-mismatch');
  assert.equal(run({request:request('refund',{creditMinor:4001})}).reason,'amount-exceeds-eligible');
  assert.equal(run({request:request('refund',{creditMinor:4000})}).reason,'unsupported-action');
});
test('open dispute suppresses reminders; overdue is review only',()=>{
  assert.equal(run({invoice:invoice({status:'overdue',disputeOpen:true}),request:request('reminder_review')}).reason,'open-dispute');
  assert.equal(run({invoice:invoice({status:'overdue'}),request:request('reminder_review')}).status,'review');
  assert.equal(run({request:request('reminder_review')}).reason,'not-overdue');
});
test('zero/negative/fractional/overflow evidence and invalid status denied',()=>{
  for(const amountMinor of [0,-1,NaN,Infinity,1.5,'4000',2147483648]) assert.throws(()=>run({receipts:[receipt({amountMinor})]}),/receipt/);
  assert.throws(()=>run({receipts:[receipt({amountMinor:2147483647}),receipt({receiptId:'r2',sourceRef:'s2',amountMinor:1})]}),/amount-overflow/);
  assert.throws(()=>run({invoice:invoice({status:'sent'})}),/invoice/);
  assert.equal(run({invoice:invoice({status:'paid',paidMinor:0,totalMinor:0}),receipts:[]}).status,'observed');
});
test('strict JSON evidence rejects caller methods, getters and extra fields',()=>{
  let invoked=false; const r=receipt();Object.defineProperty(r,'status',{enumerable:true,get(){invoked=true;return 'settled';}});
  assert.throws(()=>run({receipts:[r]}),/shape/);const rows=[receipt()];rows[Symbol.iterator]=function*(){invoked=true;yield receipt();};assert.throws(()=>run({receipts:rows}),/array/);
  assert.throws(()=>run({receipts:[receipt({verified:true})]}),/shape/);assert.equal(invoked,false);
});
test('10k evaluations, no mutation or external effects',t=>{
  const input=fixture(),before=JSON.stringify(input),start=performance.now();
  for(let i=0;i<10000;i++) assert.equal(assessInvoiceCorrection(context,input).status,'observed');
  t.diagnostic(`10000 evaluations: ${(performance.now()-start).toFixed(2)} ms`);assert.equal(JSON.stringify(input),before);
});
