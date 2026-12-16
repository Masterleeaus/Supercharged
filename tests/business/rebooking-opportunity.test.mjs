import test from 'node:test';
import assert from 'node:assert/strict';
import { readRebookingOpportunities } from '../../server/modules/business/rebooking-opportunity.mjs';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const co = id(1), client = id(2), service = id(3), job = id(4);
const now = new Date('2026-12-16T10:00:00Z');
const row = { companyId: co, clientId: client, assessedAt: now, serviceId: service, jobId: job, serviceName: 'Cleaning', completedAt: new Date('2026-11-16T10:00:00Z'), openJob: false, activeBooking: false, unboundBooking: false };
function database(rows) {
  return { async query(sql, params) {
    assert.deepEqual(params, [co, client]);
    assert.match(sql, /q\.company_id=c\.company_id AND q\.client_id=c\.id/);
    assert.match(sql, /w\.client_id=c\.id/);
    assert.match(sql, /w\.status='completed'/);
    assert.match(sql, /bl\.company_id=b\.company_id AND bl\.booking_id=b\.id/);
    assert.match(sql, /bl\.client_id=c\.id/);
    assert.match(sql, /LIMIT 101/);
    assert.doesNotMatch(sql, /\b(?:INSERT|UPDATE|DELETE)\b/i);
    return { rows };
  } };
}
const read = (rows, days = 30) => readRebookingOpportunities(database(rows), co, client, days);

test('completed canonical service at configured threshold becomes a review candidate, not send authority', async () => {
  const out = await read([row]);
  assert.equal(out.opportunities[0].status, 'due_for_review');
  assert.equal(out.opportunities[0].lastCompletedJobId, job);
  assert.equal(out.sendAuthorized, false);
  assert.equal(out.assessedAt, now.toISOString());
  assert.equal((await read([row], 31)).opportunities[0].status, 'not_due');
});
test('existing booking, open job and unresolved booking identity suppress due candidate', async () => {
  for (const [field, status] of [['activeBooking','existing_booking'],['openJob','open_job'],['unboundBooking','booking_identity_review']]) {
    assert.equal((await read([{ ...row, [field]: true }])).opportunities[0].status, status);
  }
});
test('missing or future completion evidence does not become due', async () => {
  for (const completedAt of [null, new Date(NaN), new Date(now.getTime()+1)]) {
    const result = await read([{ ...row, completedAt }]);
    assert.equal(result.opportunities[0].status, 'completion_unverified');
    assert.equal(result.opportunities[0].lastCompletedAt, null);
  }
});
test('unknown customer and no completed service are distinct', async () => {
  assert.equal(await read([]), null);
  assert.deepEqual((await read([{ ...row, serviceId: null, jobId: null, completedAt: null }])).opportunities, []);
});
test('foreign tenant/customer, duplicate service and unknown boolean evidence fail closed', async () => {
  for (const invalid of [[{ ...row, companyId: id(9) }],[{ ...row, clientId: id(9) }],[row,row],[{ ...row, activeBooking: null }]]) await assert.rejects(read(invalid), /Invalid rebooking snapshot/);
});
test('invalid interval and identifiers cannot reach storage', async () => {
  const db = { query() { assert.fail('unexpected database access'); } };
  for (const days of [0,3651,NaN,2.5,'30']) await assert.rejects(readRebookingOpportunities(db,co,client,days), TypeError);
  await assert.rejects(readRebookingOpportunities(db,'bad',client,30), TypeError);
});
test('bounded output indicates truncation and never implies complete coverage', async () => {
  const rows = Array.from({length:101},(_,i)=>({...row,serviceId:id(i+100)}));
  const out = await read(rows);
  assert.equal(out.opportunities.length,100);
  assert.equal(out.truncated,true);
  assert.equal(out.sendAuthorized,false);
});
