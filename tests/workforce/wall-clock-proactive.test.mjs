import test from 'node:test';
import assert from 'node:assert/strict';
import { createProactiveRunner } from '../../server/workforce/capabilities/proactive.ts';
import { createScheduler } from '../../server/workforce/runtime/scheduler.ts';

const stamp = (value) => Date.parse(value);
const retry = { baseMs: 10, maxMs: 40, maxAttempts: 2 };
function fixture(start, options = {}) {
  const clock = { now: stamp(start) };
  const calls = [];
  const plan = {
    mode: 'team', companyId: 'co-a', connectionId: 'native',
    duties: [{
      key: 'quotes:follow-up', packId: 'quotes', dutyId: 'follow-up',
      roleId: 'specialist', teamId: 'sales', agentId: 'agent-a',
      trigger: { type: 'schedule', every: options.every ?? '1d', at: '09:00' },
      task: 'Prepare a draft', tools: [],
    }],
    limits: { sales: { maxRunsPerDay: options.cap ?? 10, runBudget: { maxTokens: 100, maxToolCalls: 1 } } },
  };
  const deps = {
    now: () => clock.now,
    roles: { getRole: id => ({ id, handoffTo: [] }) },
    engine: { createRun: async input => {
      calls.push(input);
      return { ok: true, run: { id: 'run-' + calls.length } };
    } },
    ...('zone' in options ? { timeZoneForCompany: () => options.zone } : { timeZoneForCompany: () => 'Australia/Melbourne' }),
  };
  return { clock, calls, plan, deps };
}

for (const [name, start, first, second] of [
  ['spring', '2026-10-02T22:00:00Z', '2026-10-02T23:00:00Z', '2026-10-03T22:00:00Z'],
  ['autumn', '2027-04-02T21:00:00Z', '2027-04-02T22:00:00Z', '2027-04-03T23:00:00Z'],
]) {
  test('daily duty stays at 09:00 Melbourne over ' + name + ' transition', async () => {
    const { clock, calls, plan, deps } = fixture(start);
    const runner = createProactiveRunner(plan, deps);
    const scheduler = createScheduler({ now: deps.now, retry });
    scheduler.schedule(runner.jobs[0]);
    assert.equal(scheduler.list('co-a')[0].runAt, stamp(first));
    clock.now = stamp(first) - 1;
    assert.equal((await scheduler.tick()).attempts, 0);
    clock.now = stamp(first);
    assert.equal((await scheduler.tick()).attempts, 1);
    assert.equal(scheduler.list('co-a')[0].runAt, stamp(second));
    assert.equal((await scheduler.tick()).attempts, 0);
    clock.now = stamp(second);
    await scheduler.tick();
    assert.equal(calls.length, 2);
    assert.ok(calls.every(c => c.companyId === 'co-a'));
    assert.deepEqual(scheduler.list('co-b'), []);
  });
}

test('calendar retry uses original slot and retains a seven local day cadence', async () => {
  const { clock, calls, plan, deps } = fixture('2026-10-02T22:00:00Z', { every: '7d' });
  const original = deps.engine.createRun;
  let attempts = 0;
  deps.engine.createRun = async input => {
    if (++attempts === 1) return { ok: false, reason: 'temporary' };
    return original(input);
  };
  const runner = createProactiveRunner(plan, deps);
  const scheduler = createScheduler({ now: deps.now, retry });
  scheduler.schedule(runner.jobs[0]);
  clock.now = stamp('2026-10-02T23:00:00Z');
  await scheduler.tick();
  assert.equal(scheduler.list('co-a')[0].runAt, clock.now + 10);
  clock.now += 10;
  await scheduler.tick();
  assert.equal(scheduler.list('co-a')[0].runAt, stamp('2026-10-09T22:00:00Z'));
  assert.equal(calls.length, 1);
});

test('bad or missing supplied time zone refuses construction; legacy interval stays supported', () => {
  for (const zone of ['Not/A_Zone', undefined, '']) {
    const { plan, deps } = fixture('2026-10-02T22:00:00Z', { zone });
    assert.throws(() => createProactiveRunner(plan, deps), /invalid company time zone/);
  }
  const { plan, deps } = fixture('2026-10-02T22:00:00Z');
  delete deps.timeZoneForCompany;
  deps.localOffsetMinutes = () => 600;
  const runner = createProactiveRunner(plan, deps);
  assert.equal(runner.jobs[0].intervalMs, 86_400_000);
  assert.equal(runner.jobs[0].runAt, stamp('2026-10-02T23:00:00Z'));
});

test('daily cap resets at business local midnight, not UTC midnight', async () => {
  const { clock, calls, plan, deps } = fixture('2026-12-18T12:59:59Z', { cap: 1 });
  const runner = createProactiveRunner(plan, deps);
  assert.equal((await runner.runDuty('quotes:follow-up')).status, 'queued');
  assert.equal((await runner.runDuty('quotes:follow-up')).status, 'skipped');
  clock.now = stamp('2026-12-18T13:00:00Z');
  assert.equal(runner.runsToday('sales'), 0);
  assert.equal((await runner.runDuty('quotes:follow-up')).status, 'queued');
  assert.equal(calls.length, 2);
});

test('invalid calendar slot cannot dispatch work; conflicting cadence is rejected', async () => {
  const clock = { now: 100 };
  let calls = 0;
  const scheduler = createScheduler({ now: () => clock.now, retry });
  const spec = { id: 'calendar', companyId: 'co-a', agentId: 'agent-a', kind: 'recurring',
    workKind: 'scheduled', runAt: 100, nextSlotAt: slot => slot, work: () => calls++ };
  assert.throws(() => scheduler.schedule({ ...spec, intervalMs: 100 }), /without intervalMs/);
  scheduler.schedule(spec);
  await scheduler.tick();
  assert.equal(calls, 0);
  assert.equal(scheduler.attempts('co-a')[0].ok, false);
  assert.equal(scheduler.attempts('co-a')[0].error, 'invalid recurring slot');
});
