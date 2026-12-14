import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ensureOverdueReviewTask } from '../../server/modules/business/overdue-review-task.mjs';
import { createBusinessActionPort } from '../../server/workforce/smart-tasks/business-actions.ts';

const companyId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const staffTaskId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const actor = 'owner';
const runKey = 'a'.repeat(64);
const day = '2026-12-14';
function database(options = {}) {
  let saved = null;
  const calls = [];
  return { calls, async query(sql, values) {
    calls.push({sql,values});
    if (sql.includes('business_actor_role')) return { rows: [{companyId:options.scope ?? companyId,role:options.role ?? 'owner',reviewDay:day}] };
    if (sql.includes('pg_advisory_xact_lock')) return {rows:[{}]};
    if (sql.includes('FROM public.smart_task_effect_receipts')) return {rows:saved?[saved]:[]};
    if (sql.includes('FROM public.service_invoices')) return {rows:options.empty?
      [{companyId,currency:null,count:null,outstandingCents:null}]:
      [{companyId,currency:'AUD',count:'2',outstandingCents:'10500'}]};
    if (sql.includes('INSERT INTO public.staff_tasks')) return {rows:[{id:staffTaskId,companyId,kind:'staff'}]};
    if (sql.includes('INSERT INTO public.smart_task_effect_receipts')) {
      if (options.failReceipt) throw Error('receipt write failed');
      saved = {companyId,effect:'overdue_invoice_review',reviewDay:day,staffTaskId};
      return {rows:[saved]};
    }
    throw Error('Unexpected SQL');
  }};
}

test('native staff task and receipt share the transaction, dedupe independent of run key', async () => {
  const db = database();
  assert.deepEqual(await ensureOverdueReviewTask(db,companyId,actor,runKey),{status:'created',staffTaskId,reviewDay:day});
  assert.deepEqual(await ensureOverdueReviewTask(db,companyId,actor,'b'.repeat(64)),{status:'existing',staffTaskId,reviewDay:day});
  const writes = db.calls.filter(c=>c.sql.includes('INSERT INTO'));
  assert.equal(writes.length,2);
  assert.deepEqual(writes[0].values,[companyId,'Overdue invoices to review','Review current overdue service invoices. Outstanding invoice count at creation: 2.']);
  assert.deepEqual(writes[1].values,[companyId,'overdue_invoice_review',day,staffTaskId,actor,runKey]);
  const locks = db.calls.filter(c=>c.sql.includes('pg_advisory_xact_lock'));
  assert.equal(locks.length,2);
  assert.deepEqual(locks[0].values,locks[1].values);
  assert.ok(db.calls.indexOf(locks[0]) < db.calls.indexOf(writes[0]));
  assert.doesNotMatch(db.calls.map(c=>c.sql).join(' '),/UPDATE public.service_invoices|INSERT INTO public.service_invoice_payments/);
});

test('fresh zero balance skips writes; wrong tenant or revoked role fails before any write', async () => {
  const empty = database({empty:true});
  assert.deepEqual(await ensureOverdueReviewTask(empty,companyId,actor,runKey),{status:'no_overdue',reviewDay:day});
  assert.ok(empty.calls.every(c=>!c.sql.includes('INSERT')));
  for (const opts of [{scope:other},{role:'member'},{role:'deleted'}]) {
    const db = database(opts);
    await assert.rejects(ensureOverdueReviewTask(db,companyId,actor,runKey),/authorization denied/);
    assert.equal(db.calls.length,1);
  }
});

test('receipt failure propagates so the transaction owner must roll back the task', async () => {
  const db = database({failReceipt:true});
  await assert.rejects(ensureOverdueReviewTask(db,companyId,actor,runKey),/receipt write failed/);
  assert.equal(db.calls.filter(c=>c.sql.includes('INSERT INTO public.staff_tasks')).length,1);
  assert.equal(db.calls.filter(c=>c.sql.includes('COMMIT')).length,0);
});

test('only exact overdue-review intent is bound; input cannot set actor, assignee or arbitrary title', async () => {
  const db = database();
  const port = createBusinessActionPort({
    async withAuthorizedRead() {throw Error('Unexpected read port');},
    async withAuthorizedWrite(_request,write) {return write(db,actor);},
  });
  const request = {companyId,taskId:'overdue-invoice-check',runKey,stepId:'task',action:'staff_tasks.create',
    input:{title:'Overdue invoices to review',count:99},idempotencyKey:runKey+'#task',approved:false};
  const good = await port.perform(request);
  assert.equal(good.ok,true);
  assert.equal(good.output.status,'created');
  assert.ok(db.calls.find(c=>c.sql.includes('INSERT INTO public.staff_tasks')).values[2].endsWith('2.'));
  const before = db.calls.length;
  for (const patch of [
    {input:{title:'Arbitrary task',count:1}}, {input:{...request.input,actorId:'other'}},
    {input:{...request.input,assigneeUserId:other}}, {input:{title:request.input.title,count:0}},
    {input:{title:request.input.title,get count(){throw Error('getter');}}},
    {action:'escalations.create'}, {action:'messages.send'}, {approved:true}, {idempotencyKey:'different'},
  ]) assert.equal((await port.perform({...request,...patch})).ok,false);
  assert.equal(db.calls.length,before);
});

test('migration candidate uses canonical staff task FK, append-only receipt, tenant RLS and protected rollback', () => {
  const up = readFileSync(new URL('../../migrations/candidates/smart_task_effect_receipts.sql',import.meta.url),'utf8');
  const down = readFileSync(new URL('../../migrations/candidates/smart_task_effect_receipts.down.sql',import.meta.url),'utf8');
  assert.match(up,/PRIMARY KEY\(company_id,effect,review_day\)/);
  assert.match(up,/FOREIGN KEY\(company_id,staff_task_id\) REFERENCES public.staff_tasks\(company_id,id\) ON DELETE RESTRICT/);
  assert.match(up,/FORCE ROW LEVEL SECURITY/);
  assert.match(up,/business_actor_role\(company_id,actor_user_id\)/);
  assert.doesNotMatch(up,/GRANT (?:UPDATE|DELETE|TRUNCATE|ALL)/);
  assert.match(down,/SET LOCAL row_security=off/);
  assert.match(down,/ERRCODE='55000'/);
});
