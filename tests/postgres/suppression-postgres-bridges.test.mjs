// Bridges and the lead inbox on real PostgreSQL (issue #359, migration 0036). CI job suppression-postgres.
// Run: SUPPRESSION_PG_DISPOSABLE=true SUPPRESSION_PG_INTEGRATION_URL=... node --test --experimental-transform-types tests/postgres/suppression-postgres-bridges.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createPostgresBridgeRowStore } from '../../server/connectors/bridge/bridge-pg.ts';
import { createBridgeStore } from '../../server/connectors/bridge/bridge-store.ts';
import { createPostgresLeadInboxStore } from '../../server/connectors/leads/intake-lead-pg.ts';
import { enabled, fixture } from './suppression-postgres-support.mjs';

const box = {
  sealString: (plain, companyId) => `v1:${Buffer.from(`${companyId}|${plain}`).toString('base64')}`,
  openString: (sealed, companyId) => {
    const text = Buffer.from(sealed.split(':')[1], 'base64').toString();
    const cut = text.indexOf('|');
    if (text.slice(0, cut) !== companyId) throw new Error('cannot open');
    return text.slice(cut + 1);
  },
};

test('a bridge survives a new store, keeps only a sealed secret, and stays inside its company', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const a = randomUUID();
    const b = randomUUID();
    const store = createBridgeStore({ rows: createPostgresBridgeRowStore({ pool: f.pool }), box });
    const { bridge, secret } = await store.create(a, {
      label: 'Zapier', connectorId: 'supercharged', allowedActions: ['lead.create'],
      outboundUrl: 'https://hooks.zapier.com/hooks/catch/1/x/', outboundEvents: ['booking.created'],
    }, 'admin-1');

    const again = createBridgeStore({ rows: createPostgresBridgeRowStore({ pool: f.pool }), box });
    const loaded = await again.load(a, bridge.bridgeId);
    assert.equal(loaded.secret, secret);
    assert.deepEqual(loaded.allowedActions, ['lead.create']);
    assert.equal(await again.load(b, bridge.bridgeId), null, 'company B cannot load it');
    assert.equal((await again.subscribersFor(a, 'booking.created')).length, 1);
    assert.equal((await again.subscribersFor(a, 'invoice.paid')).length, 0);

    const raw = await withTenant(f.pool, a, (client) => client.query('SELECT secret_sealed FROM connector_bridges WHERE company_id = $1', [a]));
    assert.ok(!raw.rows[0].secret_sealed.includes(secret), 'no plain secret in the table');
    const leaked = await withTenant(f.pool, b, (client) => client.query('SELECT count(*)::int AS n FROM connector_bridges WHERE company_id = $1', [a]));
    assert.equal(leaked.rows[0].n, 0, 'row-level security hides company A from company B');

    assert.equal(await again.remove(a, bridge.bridgeId), true);
    assert.equal(await again.load(a, bridge.bridgeId), null);
  } finally {
    await f.close();
  }
});

test('the lead inbox stores a source reference once and keeps companies apart', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const a = randomUUID();
    const b = randomUUID();
    const leads = createPostgresLeadInboxStore({ pool: f.pool });
    const lead = { source: 'bridge', sourceRef: 'zap-1', name: 'Sam', email: 'sam@example.com', message: 'Quote please', receivedAt: '2026-12-13T01:00:00.000Z' };
    const first = await leads.save(a, lead);
    const second = await leads.save(a, lead);
    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(second.leadId, first.leadId);
    const other = await leads.save(b, lead);
    assert.equal(other.created, true, 'the same reference in another company is a different lead');
    assert.equal((await leads.list(a, 10)).length, 1);
    assert.equal((await leads.list(b, 10)).length, 1);
    assert.equal((await leads.list(a, 10))[0].email, 'sam@example.com');
  } finally {
    await f.close();
  }
});

test('the lead inbox keeps the origin and links the same customer to their first lead (#358)', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const a = randomUUID();
    const leads = createPostgresLeadInboxStore({ pool: f.pool });
    const first = await leads.save(a, { source: 'widget', sourceRef: 'appt_1', name: 'Jo', phone: '0400111222', message: 'Booked', receivedAt: '2026-12-13T01:00:00.000Z' });
    const second = await leads.save(a, { source: 'bridge', sourceRef: 'zap-9', origin: 'airtasker', name: 'Jo', phone: '0400111222', message: 'Quote', receivedAt: '2026-12-13T02:00:00.000Z' });
    assert.equal(first.customerLeadId, null);
    assert.equal(second.customerLeadId, first.leadId);
    const listed = await leads.list(a, 10);
    assert.equal(listed[0].origin, 'airtasker');
    assert.equal(listed[0].customerLeadId, first.leadId);
    assert.equal(listed[1].customerLeadId, null);
  } finally {
    await f.close();
  }
});
