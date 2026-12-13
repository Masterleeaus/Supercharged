// Issue #554: the Plivo SMS adapter runs the shared pre-send gate before the provider is called.
// The HTTP client is a stub: no network. The gate is the real createPreSendGate with injected ports.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSmsProviderAdapter } from '../../server/modules/comms/sms-provider-adapter.ts';
import { createPreSendGate } from '../../server/modules/comms/presend-gate.ts';
import { createSuppressionList } from '../../server/modules/comms/suppression.ts';

const COMPANY = '11111111-2222-4333-8444-555555555555';
const PHONE = '+61400000000';
const NOON_UTC = '2026-11-03T12:00:00Z';

const optedIn = (consents) => ({
  handles: { phone: PHONE },
  consents: consents ?? [{ channel: 'sms', action: 'opt_in', at: '2026-01-01T00:00:00Z', source: 'contact' }],
  timezone: 'UTC',
});

function setup({ adapterContact = optedIn(), gateContact = optedIn(), gateThrows = false, recordThrows = false } = {}) {
  const calls = [];
  const blocked = [];
  const suppression = createSuppressionList();
  const real = createPreSendGate({
    suppression,
    async loadContact() { return gateContact; },
    async loadQuietHours() { return null; },
    now: () => new Date(NOON_UTC),
    async recordBlocked(record) {
      if (recordThrows) throw new Error('store down');
      blocked.push(record);
    },
  });
  const gate = gateThrows
    ? { check: async () => { throw new Error('gate down'); }, recordBlock: real.recordBlock }
    : real;
  const adapter = createSmsProviderAdapter({
    accountId: 'AC0123456789abcdef',
    authToken: 'super-secret-token-value',
    fromNumber: '+61499999999',
    http: async (url, init) => {
      calls.push({ url, init });
      return { ok: true, status: 202, json: async () => ({ message_uuid: ['SM123'] }) };
    },
    resolveCompany: async () => ({ quietHours: null }),
    resolveContact: async () => adapterContact,
    now: () => Date.parse(NOON_UTC),
    gate,
    gateSurface: 'inbox',
  });
  return { adapter, calls, blocked };
}

const send = (adapter) => adapter.send({ companyId: COMPANY, to: PHONE, body: 'Hi', actorId: 'staff-1' });

test('a send the gate allows reaches the provider once', async () => {
  const { adapter, calls, blocked } = setup();
  const result = await send(adapter);
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(blocked, []);
});

test('a gate block stops the send before the provider and is recorded with its reason', async () => {
  // The adapter's own contact still shows consent; the gate's contact has opted out since.
  const { adapter, calls, blocked } = setup({
    gateContact: optedIn([
      { channel: 'sms', action: 'opt_in', at: '2026-01-01T00:00:00Z', source: 'contact' },
      { channel: 'sms', action: 'opt_out', at: '2026-02-01T00:00:00Z', source: 'contact' },
    ]),
  });
  const result = await send(adapter);
  assert.deepEqual(result, { ok: false, reason: 'opted_out' });
  assert.equal(calls.length, 0);
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].reason, 'opted_out');
  assert.equal(blocked[0].channel, 'sms');
  assert.equal(blocked[0].surface, 'inbox');
  assert.equal(blocked[0].actorId, 'staff-1');
});

test('a gate with no contact for the number blocks the send', async () => {
  const { adapter, calls } = setup({ gateContact: null });
  const result = await send(adapter);
  assert.equal(result.ok, false);
  assert.equal(calls.length, 0);
});

test('a gate that throws fails closed with gate_error and no provider call', async () => {
  const { adapter, calls } = setup({ gateThrows: true });
  assert.deepEqual(await send(adapter), { ok: false, reason: 'gate_error' });
  assert.equal(calls.length, 0);
});

test('a block that cannot be recorded fails closed with gate_error and no provider call', async () => {
  const { adapter, calls } = setup({ gateContact: null, recordThrows: true });
  assert.deepEqual(await send(adapter), { ok: false, reason: 'gate_error' });
  assert.equal(calls.length, 0);
});

test('without a gate the adapter keeps its own checks (existing wiring is unchanged)', async () => {
  const calls = [];
  const adapter = createSmsProviderAdapter({
    accountId: 'AC0123456789abcdef',
    authToken: 'super-secret-token-value',
    fromNumber: '+61499999999',
    http: async (url, init) => { calls.push(url); return { ok: true, status: 202, json: async () => ({ message_uuid: ['SM9'] }) }; },
    resolveCompany: async () => ({ quietHours: null }),
    resolveContact: async () => optedIn(),
    now: () => Date.parse(NOON_UTC),
  });
  const result = await adapter.send({ companyId: COMPANY, to: PHONE, body: 'Hi' });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
});
