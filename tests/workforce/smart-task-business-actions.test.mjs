import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectOverdueServiceInvoices } from '../../server/modules/business/service-invoice-overdue.mjs';
import { createBusinessActionPort } from '../../server/workforce/smart-tasks/business-actions.ts';
import { runSmartTask, createMemoryRunClaims } from '../../server/workforce/smart-tasks/runner.ts';
import { instantiateTemplate } from '../../server/workforce/smart-tasks/templates.ts';

const companyId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const empty = {companyId,currency:null,count:null,outstandingCents:null};
const aud = {companyId,currency:'AUD',count:'2',outstandingCents:'10500'};
const usd = {companyId,currency:'USD',count:'1',outstandingCents:'2000'};
function db(rows) {
  return {calls:[],async query(sql,values) {
    this.calls.push({sql,values});
    return {rows,rowCount:rows.length};
  }};
}
function request(patch = {}) {
  return {companyId,taskId:'overdue-invoice-check',runKey:'run',stepId:'overdue',
    action:'invoices.overdue_summary',input:{},idempotencyKey:'run#overdue',approved:false,...patch};
}

test('canonical read uses tenant pin, database clock, payable statuses and currency-specific balance', async () => {
  const store = db([aud,usd]);
  assert.deepEqual(await inspectOverdueServiceInvoices(store,companyId),{
    count:3,byCurrency:[{currency:'AUD',count:2,outstandingCents:10500},{currency:'USD',count:1,outstandingCents:2000}],
  });
  assert.equal(store.calls.length,1);
  const {sql,values} = store.calls[0];
  assert.deepEqual(values,[companyId]);
  assert.match(sql,/FROM public\.service_invoices i/);
  assert.match(sql,/i\.company_id=\$1 AND i\.company_id=scope\.company_id/);
  assert.match(sql,/current_setting\('app.company_id',true\)/);
  assert.match(sql,/i\.status IN \('sent','partial','overdue'\)/);
  assert.match(sql,/i\.due_at<now\(\) AND i\.paid_cents<i\.total_cents/);
  assert.match(sql,/sum\(i\.total_cents::bigint-i\.paid_cents::bigint\)/);
  assert.match(sql,/GROUP BY i\.currency/);
  assert.doesNotMatch(sql,/\b(?:INSERT|UPDATE|DELETE)\b/);
});

test('empty is valid only with verified matching scope; corrupt or oversized aggregates fail closed', async () => {
  assert.deepEqual(await inspectOverdueServiceInvoices(db([empty]),companyId),{count:0,byCurrency:[]});
  for (const rows of [[],[{...empty,companyId:null}],[{...empty,companyId:other}],
    [aud,{...usd,companyId:other}],[aud,aud],[{...aud,currency:'aud'}],[{...aud,count:'0'}],
    [{...aud,count:'-1'}],[{...aud,outstandingCents:'1'}],[{...aud,outstandingCents:'9007199254740992'}],
    Array.from({length:257},()=>aud)]) {
    await assert.rejects(inspectOverdueServiceInvoices(db(rows),companyId));
  }
  const store = db([empty]);
  await assert.rejects(inspectOverdueServiceInvoices(store,'invalid'),TypeError);
  assert.equal(store.calls.length,0);
});

test('action port requires authorized read and refuses unbound effects or input overrides', async () => {
  const store = db([aud]);
  const seen = [];
  const port = createBusinessActionPort({async withAuthorizedRead(req,read) {seen.push(req);return read(store);}});
  assert.deepEqual(await port.perform(request()),{ok:true,output:{count:2,byCurrency:[{currency:'AUD',count:2,outstandingCents:10500}]}});
  for (const patch of [{action:'messages.send'},{action:'staff_tasks.create'},{action:'constructor'},
    {approved:true},{input:{companyId:other}},{input:{currency:'AUD'}},{input:Object.create({companyId:other})}]) {
    const refused = await port.perform(request(patch));
    assert.equal(refused.ok,false);
    assert.equal(refused.retryable,false);
  }
  assert.equal(seen.length,1);
  assert.equal(store.calls.length,1);
});

test('authorization denial and DB failure are not converted into no overdue invoices', async () => {
  const denied = createBusinessActionPort({async withAuthorizedRead() {throw Error('denied');}});
  await assert.rejects(denied.perform(request()),/denied/);
  const failed = createBusinessActionPort({async withAuthorizedRead(_req,read) {
    return read({async query() {throw Error('database unavailable');}});
  }});
  await assert.rejects(failed.perform(request()),/database unavailable/);
});

test('existing overdue template stops with no writes when native summary is empty', async () => {
  const store = db([empty]);
  const actions = createBusinessActionPort({async withAuthorizedRead(_req,read) {return read(store);}});
  const task = {...instantiateTemplate('overdue-invoice-check',{companyId,ownerUserId:'owner'}),state:'active'};
  const result = await runSmartTask(task,{kind:'schedule',ref:'slot-1',facts:{companyId}},{
    actions,claims:createMemoryRunClaims(),now:()=>1000,
  });
  assert.equal(result.receipt.outcome,'completed');
  assert.equal(result.receipt.reason,'stopped_at_stop-none');
  assert.equal(result.receipt.aiCalls,0);
  assert.equal(store.calls.length,1);
});
