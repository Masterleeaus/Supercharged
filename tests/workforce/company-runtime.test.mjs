/**
 * Tests for server/workforce/runtime/company-runtime.ts: one workforce runtime per business.
 * The compose function is a fake that records each call, so no store or catalogue loads.
 * Run: node --test --experimental-transform-types tests/workforce/company-runtime.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCompanyRuntimeFactory,
  getActiveCompanyRuntimeFactory,
  setActiveCompanyRuntimeFactory,
} from '../../server/workforce/runtime/company-runtime.ts';

const A = 'co-a';
const B = 'co-b';

function fakeRoster(byCompany) {
  const calls = [];
  return {
    calls,
    byCompany,
    async listAgents(companyId) {
      calls.push(companyId);
      const rows = byCompany[companyId];
      if (rows instanceof Error) throw rows;
      return rows ?? [];
    },
  };
}

function fakeCompose() {
  const calls = [];
  return {
    calls,
    compose(companyScope, rosterStore) {
      calls.push({ companyScope, rosterStore });
      return { companyScope, rosterStore };
    },
  };
}

test('rejects bad business ids without reading the roster', async () => {
  const roster = fakeRoster({});
  const c = fakeCompose();
  const factory = createCompanyRuntimeFactory({ compose: c.compose, roster });
  for (const id of [undefined, null, '', ' ', '../x', 0, -1, 1.5, {}, 'a'.repeat(129)]) {
    assert.equal(await factory.forCompany(id), null);
  }
  assert.equal(roster.calls.length, 0);
  assert.equal(c.calls.length, 0);
});

test('composes once per business with its scope and only its active agents', async () => {
  const roster = fakeRoster({
    [A]: [
      { agentId: 'ag-1', roleId: 'coordinator', status: 'active' },
      { agentId: 'ag-2', roleId: 'writer', status: 'paused' },
      { agentId: 'ag-3', roleId: 'writer', status: 'retired' },
    ],
  });
  const c = fakeCompose();
  const factory = createCompanyRuntimeFactory({ compose: c.compose, roster });
  const first = await factory.forCompany(A);
  assert.ok(first);
  assert.equal(first.companyScope, A);
  assert.deepEqual(first.rosterStore.listAgents(A), [{ agentId: 'ag-1', roleId: 'coordinator' }]);
  assert.deepEqual(first.rosterStore.listAgents(B), [], 'another business sees no agents');
  assert.equal(await factory.forCompany(A), first);
  assert.equal(c.calls.length, 1);
  assert.equal(factory.size(), 1);
});

test('normalises ids the way the tenant guard does', async () => {
  const roster = fakeRoster({ 7: [{ agentId: 'ag', roleId: 'coordinator', status: 'active' }] });
  const c = fakeCompose();
  const factory = createCompanyRuntimeFactory({ compose: c.compose, roster });
  const fromNumber = await factory.forCompany(7);
  assert.equal(await factory.forCompany('7'), fromNumber);
  assert.equal(fromNumber.companyScope, '7');
  assert.equal(c.calls.length, 1);
});

test('concurrent first calls share one composition', async () => {
  const roster = fakeRoster({ [A]: [] });
  const c = fakeCompose();
  const factory = createCompanyRuntimeFactory({ compose: c.compose, roster });
  const [x, y, z] = await Promise.all([factory.forCompany(A), factory.forCompany(A), factory.forCompany(A)]);
  assert.equal(x, y);
  assert.equal(y, z);
  assert.equal(c.calls.length, 1);
});

test('refreshes the roster snapshot on every call', async () => {
  const roster = fakeRoster({ [A]: [{ agentId: 'ag-1', roleId: 'coordinator', status: 'active' }] });
  const c = fakeCompose();
  const factory = createCompanyRuntimeFactory({ compose: c.compose, roster });
  const runtime = await factory.forCompany(A);
  roster.byCompany[A] = [{ agentId: 'ag-1', roleId: 'coordinator', status: 'paused' }];
  await factory.forCompany(A);
  assert.deepEqual(runtime.rosterStore.listAgents(A), [], 'a paused agent drops out');
  roster.byCompany[A] = [{ agentId: 'ag-9', roleId: 'coordinator', status: 'active' }];
  await factory.forCompany(A);
  assert.deepEqual(runtime.rosterStore.listAgents(A), [{ agentId: 'ag-9', roleId: 'coordinator' }]);
});

test('a roster that cannot be read gives no runtime and keeps the old snapshot', async () => {
  const roster = fakeRoster({ [A]: [{ agentId: 'ag-1', roleId: 'coordinator', status: 'active' }] });
  const c = fakeCompose();
  const factory = createCompanyRuntimeFactory({ compose: c.compose, roster });
  const runtime = await factory.forCompany(A);
  roster.byCompany[A] = new Error('db down');
  assert.equal(await factory.forCompany(A), null);
  roster.byCompany[A] = [{ agentId: 'x', status: 'active' }];
  assert.equal(await factory.forCompany(A), null, 'a malformed row is refused');
  roster.byCompany[A] = [{ agentId: 'x', roleId: 'writer' }];
  assert.equal(await factory.forCompany(A), null, 'a row with no status is refused');
  assert.deepEqual(runtime.rosterStore.listAgents(A), [{ agentId: 'ag-1', roleId: 'coordinator' }]);
});

test('a failed composition is not kept, so a later call can retry', async () => {
  const roster = fakeRoster({ [A]: [] });
  let fail = true;
  let calls = 0;
  const factory = createCompanyRuntimeFactory({
    roster,
    compose(companyScope, rosterStore) {
      calls += 1;
      if (fail) throw new Error('compose failed');
      return { companyScope, rosterStore };
    },
  });
  assert.equal(await factory.forCompany(A), null);
  assert.equal(factory.size(), 0);
  fail = false;
  assert.ok(await factory.forCompany(A));
  assert.equal(calls, 2);
});

test('a runtime scoped to another business is refused', async () => {
  const roster = fakeRoster({ [A]: [] });
  const factory = createCompanyRuntimeFactory({
    roster,
    compose: (_scope, rosterStore) => ({ companyScope: B, rosterStore }),
  });
  assert.equal(await factory.forCompany(A), null);
  assert.equal(factory.size(), 0);
});

test('past the cap new businesses are refused and existing ones kept', async () => {
  const roster = fakeRoster({ [A]: [], [B]: [] });
  const c = fakeCompose();
  const factory = createCompanyRuntimeFactory({ compose: c.compose, roster, maxCompanies: 1 });
  const a = await factory.forCompany(A);
  assert.equal(await factory.forCompany(B), null);
  assert.equal(await factory.forCompany(A), a);
  assert.equal(factory.size(), 1);
});

test('bad configuration throws', () => {
  const roster = fakeRoster({});
  assert.throws(() => createCompanyRuntimeFactory({ roster }), TypeError);
  assert.throws(() => createCompanyRuntimeFactory({ compose: () => null }), TypeError);
  assert.throws(() => createCompanyRuntimeFactory({ compose: () => null, roster, maxCompanies: 0 }), TypeError);
});

test('the active factory can be set and cleared', () => {
  const factory = createCompanyRuntimeFactory({ compose: fakeCompose().compose, roster: fakeRoster({}) });
  setActiveCompanyRuntimeFactory(factory);
  assert.equal(getActiveCompanyRuntimeFactory(), factory);
  setActiveCompanyRuntimeFactory(null);
  assert.equal(getActiveCompanyRuntimeFactory(), null);
});
