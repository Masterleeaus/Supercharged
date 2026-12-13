// Contact consent on real PostgreSQL (issue #553, migration 0033). CI job suppression-postgres.
// Run: SUPPRESSION_PG_DISPOSABLE=true SUPPRESSION_PG_INTEGRATION_URL=... node --test --experimental-transform-types tests/postgres/suppression-postgres-consent.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createConsentStore } from '../../server/modules/comms/consent-store.ts';
import { createPostgresConsentPersistence } from '../../server/modules/comms/consent-store-postgres.ts';
import { createPostgresPreSendGate } from '../../server/modules/comms/production-presend-gate.ts';
import { enabled, fixture } from './suppression-postgres-support.mjs';

const noSettings = { getQuietHours: async () => ({ ok: true, settings: null }) };
const noAudit = async () => {};

test('consent survives a new store: an opt-in written by one store is read by another', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const companyId = randomUUID();
    const writer = createConsentStore({ persistence: createPostgresConsentPersistence({ pool: f.pool }) });
    await writer.record({ companyId, channel: 'email', address: 'Ada@Example.com ', action: 'opt_in', source: 'contact', timezone: 'Australia/Melbourne' });

    const reader = createConsentStore({ persistence: createPostgresConsentPersistence({ pool: f.pool }) });
    const contact = await reader.loadContact(companyId, 'email', 'ada@example.com');
    assert.equal(contact.handles.email, 'ada@example.com');
    assert.equal(contact.consents.length, 1);
    assert.equal(contact.consents[0].action, 'opt_in');
    assert.equal(contact.timezone, 'Australia/Melbourne');
  } finally {
    await f.close();
  }
});

test('the production gate allows a consented email, then refuses it after an opt-out', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const companyId = randomUUID();
    const gate = createPostgresPreSendGate({ pool: f.pool, write: noAudit, settings: noSettings });
    const check = () => gate.check({ companyId, channel: 'email', address: 'bob@example.com', surface: 'reminder', actorId: 'system' });

    assert.deepEqual(await check(), { allowed: false, reason: 'no_consent' }, 'no record means no send');
    await gate.consent.record({ companyId, channel: 'email', address: 'bob@example.com', action: 'opt_in', source: 'contact' });
    assert.deepEqual(await check(), { allowed: true });
    await gate.consent.record({ companyId, channel: 'all', address: 'bob@example.com', action: 'opt_out', source: 'contact' });
    assert.deepEqual(await check(), { allowed: false, reason: 'opted_out' });
  } finally {
    await f.close();
  }
});

test('a suppression row written elsewhere blocks the gate even with consent', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const companyId = randomUUID();
    const gate = createPostgresPreSendGate({ pool: f.pool, write: noAudit, settings: noSettings });
    await gate.consent.record({ companyId, channel: 'email', address: 'cara@example.com', action: 'opt_in', source: 'contact' });
    await withTenant(f.pool, companyId, (client) =>
      client.query(`INSERT INTO comms_suppressions (company_id, channel, address, reason) VALUES ($1, 'email', 'cara@example.com', 'complaint')`, [companyId]),
    );
    const decision = await gate.check({ companyId, channel: 'email', address: 'cara@example.com', surface: 'reminder', actorId: 'system' });
    assert.deepEqual(decision, { allowed: false, reason: 'suppressed' });
  } finally {
    await f.close();
  }
});

test('PostgreSQL row-level security: another company cannot read or use the consent', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const companyId = randomUUID();
    const otherCompanyId = randomUUID();
    const store = createConsentStore({ persistence: createPostgresConsentPersistence({ pool: f.pool }) });
    await store.record({ companyId, channel: 'email', address: 'dan@example.com', action: 'opt_in', source: 'contact' });

    const seenByOther = await withTenant(f.pool, otherCompanyId, (client) =>
      client.query(`SELECT count(*)::int AS n FROM comms_consent_events WHERE address = 'dan@example.com'`),
    );
    assert.equal(seenByOther.rows[0].n, 0);
    assert.equal(await store.loadContact(otherCompanyId, 'email', 'dan@example.com'), null);

    await assert.rejects(
      withTenant(f.pool, otherCompanyId, (client) =>
        client.query(
          `INSERT INTO comms_consent_events (company_id, channel, address, action, source, occurred_at) VALUES ($1, 'email', 'x@example.com', 'opt_in', 'staff', now())`,
          [companyId],
        ),
      ),
      'a session for one company cannot write a row for another',
    );
  } finally {
    await f.close();
  }
});

test('the application role cannot change or delete a consent event', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const companyId = randomUUID();
    const store = createConsentStore({ persistence: createPostgresConsentPersistence({ pool: f.pool }) });
    await store.record({ companyId, channel: 'sms', address: '+61400000001', action: 'opt_out', source: 'contact' });
    await assert.rejects(withTenant(f.pool, companyId, (client) => client.query(`DELETE FROM comms_consent_events WHERE company_id = $1`, [companyId])));
    await assert.rejects(withTenant(f.pool, companyId, (client) => client.query(`UPDATE comms_consent_events SET action = 'opt_in' WHERE company_id = $1`, [companyId])));
  } finally {
    await f.close();
  }
});
