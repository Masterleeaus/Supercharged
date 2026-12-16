import test from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {quoteAmounts} from '../../server/modules/business/quote-create-store.mjs';
import {calculateMultiline} from './support/multiline-money.mjs';
const ctx = {companyId:'a', currency:'AUD', pricingVersion:'v1'};
const price = (changes = {}) => ({ref:'p', companyId:'a', currency:'AUD', version:'v1', unitMinor:105, taxMode:'exclusive', taxBps:1000, ...changes});
const line = (changes = {}) => ({id:'l', priceRef:'p', quantity:1, discountBps:0, ...changes});
const input = (changes = {}) => ({...ctx, prices:[price()], lines:[line()], discountBps:0, ...changes});
const calc = changes => calculateMultiline(ctx, input(changes));
const reject = changes => assert.throws(() => calc(changes), /pricing evidence/);
test('single-line exact parity with canonical quoteAmounts, including half-cent tie and zero', () => {
  for (const cents of [0,1,5,105,10000,10000000]) for (const bps of [0,1,1000,5000,10000]) {
    const expected = quoteAmounts(cents,bps), out = calc({prices:[price({unitMinor:cents,taxBps:bps})]});
    assert.deepEqual([out.subtotalMinor,out.taxMinor,out.totalMinor],[expected.subtotalCents,expected.taxCents,expected.totalCents]);
  }
});
test('multi-line, explicit per-line discount then quote discount then tax reconcile', () => {
  const out = calc({prices:[price({unitMinor:1000}),price({ref:'q',unitMinor:500,taxMode:'exempt',taxBps:0})],lines:[line({quantity:2,discountBps:1000}),line({id:'m',priceRef:'q'})],discountBps:1000});
  assert.deepEqual([out.grossMinor,out.discountMinor,out.subtotalMinor,out.taxMinor,out.totalMinor],[2500,430,2070,162,2232]);
  for (const key of ['subtotalMinor','taxMinor','totalMinor']) assert.equal(out.lines.reduce((s,l)=>s+l[key],0),out[key]);
});
test('largest remainder tie is stable by ID, independent of input order', () => {
  const prices=[price({unitMinor:1,taxBps:0})], lines=[line({id:'z'}),line({id:'a'})];
  const a=calc({prices,lines,discountBps:5000}), b=calc({prices,lines:[...lines].reverse(),discountBps:5000});
  assert.equal(a.lines.find(l=>l.id==='a').quoteDiscountMinor,1);
  assert.deepEqual(a.lines,b.lines.reverse());
});
test('full discount and zero price preserve zero amounts', () => {
  assert.equal(calc({discountBps:10000}).totalMinor,0);
  assert.equal(calc({lines:[line({discountBps:10000})]}).totalMinor,0);
  assert.equal(calc({prices:[price({unitMinor:0})],discountBps:10000}).totalMinor,0);
});
for (const [name, changes] of [
  ['oversized string', {prices:[price({unitMinor:'99999999999999999999999999'})]}],
  ['leading zeros', {prices:[price({unitMinor:'001'})]}],
  ['negative price', {prices:[price({unitMinor:-1})]}],
  ['NaN', {prices:[price({unitMinor:NaN})]}],
  ['mixed currency', {prices:[price({currency:'USD'})]}],
  ['foreign price', {prices:[price({companyId:'b'})]}],
  ['stale price', {prices:[price({version:'v0'})]}],
  ['foreign quote', {companyId:'b'}], ['stale quote',{pricingVersion:'v0'}],
  ['missing tenant',{companyId:null}], ['unknown tax',{prices:[price({taxMode:'unknown'})]}],
  ['inclusive tax unsupported',{prices:[price({taxMode:'inclusive'})]}],
  ['exemption with tax',{prices:[price({taxMode:'exempt',taxBps:1})]}],
  ['missing tax',{prices:[price({taxBps:undefined})]}],
  ['duplicate line',{lines:[line(),line()]}], ['duplicate price',{prices:[price(),price()]}],
  ['unbound price',{lines:[line({priceRef:'unbound'})]}],
  ['forged certification',{lines:[line({certified:true})]}], ['caller totals',{totalMinor:0}],
  ['fractional quantity',{lines:[line({quantity:1.5})]}], ['zero quantity',{lines:[line({quantity:0})]}],
  ['invalid discount',{discountBps:10001}],
  ['line overflow',{prices:[price({unitMinor:2147483647})],lines:[line({quantity:2})]}],
  ['aggregate overflow',{prices:[price({unitMinor:2147483647,taxBps:0})],lines:[line(),line({id:'m'})]}],
  ['tax overflow',{prices:[price({unitMinor:2147483647})]}],
]) test(name,()=>reject(changes));
test('closed plain data: reject accessors, sparse arrays and custom iterators',()=>{
  let called=false;
  const p=price(); Object.defineProperty(p,'unitMinor',{get(){called=true;return 1;}});
  reject({prices:[p]}); reject({lines:new Array(1)});
  const lines=[line()]; lines[Symbol.iterator]=function*(){called=true;yield line();}; reject({lines});
  assert.equal(called,false);
});
test('bounded exact arithmetic benchmark, no input mutation or effects',()=>{
  const p=input({lines:Array.from({length:20},(_,i)=>line({id:`l${i}`}))}), before=JSON.stringify(p);
  const start=performance.now();
  for(let i=0;i<10000;i++) assert.equal(calculateMultiline(ctx,p).totalMinor,2320);
  console.log(`multiline money 10000 x 20 lines: ${(performance.now()-start).toFixed(1)} ms`);
  assert.equal(JSON.stringify(p),before);
});
