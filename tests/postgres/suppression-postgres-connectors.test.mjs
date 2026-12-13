// Connector stores on real PostgreSQL (issues #351 and #353, migration 0034). CI job suppression-postgres.
// Run: SUPPRESSION_PG_DISPOSABLE=true SUPPRESSION_PG_INTEGRATION_URL=... node --test --experimental-transform-types tests/postgres/suppression-postgres-connectors.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createPostgresConnectorStores, hashState } from '../../server/connectors/postgres-stores.ts';
import { CredentialVault } from '../../server/connectors/vault/credential-vault.ts';
import { createSecretBox, SECRET_KEY_ENV } from '../../server/modules/chatbot/secrets/secret-box.ts';
import { enabled, fixture } from './suppression-postgres-support.mjs';

const KEY = 'PG-CONNECTOR-TEST-KEY';

test('settings, sealed credentials and state survive a new store and stay inside their company', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const a = randomUUID();
    const b = randomUUID();
    const first = createPostgresConnectorStores({ pool: f.pool });
    const box = createSecretBox({ env: { [SECRET_KEY_ENV]: randomBytes(32).toString('base64') } });
    await first.settings.set(a, 'fake-crm', { enabled: true, config: { region: 'au' } });
    await new CredentialVault(box, first.credentials).save(a, 'fake-crm', { type: 'api_key', apiKey: KEY });
    await first.state.update(a, 'fake-crm', (s) => ({ ...s, errorCount: s.errorCount + 1, lastErrorCode: 'auth' }));

    const second = createPostgresConnectorStores({ pool: f.pool });
    assert.deepEqual(await second.settings.get(a, 'fake-crm'), { enabled: true, config: { region: 'au' } });
    const stored = await second.credentials.get(a, 'fake-crm');
    assert.ok(stored && !stored.sealed.includes(KEY), 'the key is sealed at rest');
    assert.deepEqual(await new CredentialVault(box, second.credentials).load(a, 'fake-crm'), { type: 'api_key', apiKey: KEY });
    assert.equal((await second.state.get(a, 'fake-crm')).errorCount, 1);

    assert.equal(await second.settings.get(b, 'fake-crm'), null, 'company B sees no settings');
    assert.equal(await second.credentials.get(b, 'fake-crm'), null, 'company B sees no credentials');
    assert.equal((await second.state.get(b, 'fake-crm')).errorCount, 0, 'company B sees empty state');

    // Row-level security, not just the WHERE clause: a tenant session for B reads nothing of A's.
    const leaked = await withTenant(f.pool, b, (client) =>
      client.query(`SELECT count(*)::int AS n FROM connector_credentials WHERE company_id = $1`, [a]),
    );
    assert.equal(leaked.rows[0].n, 0);

    await second.credentials.remove(a, 'fake-crm');
    await second.state.clear(a, 'fake-crm');
    assert.equal(await second.credentials.get(a, 'fake-crm'), null);
    assert.equal((await second.state.get(a, 'fake-crm')).errorCount, 0);
  } finally {
    await f.close();
  }
});

test('state updates from parallel calls are not lost', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const a = randomUUID();
    const stores = createPostgresConnectorStores({ pool: f.pool });
    await Promise.all(Array.from({ length: 8 }, () => stores.state.update(a, 'fake-crm', (s) => ({ ...s, errorCount: s.errorCount + 1 }))));
    assert.equal((await stores.state.get(a, 'fake-crm')).errorCount, 8);
  } finally {
    await f.close();
  }
});

test('a pending OAuth connect is stored hashed, works once and only for the company that started it', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const a = randomUUID();
    const b = randomUUID();
    const stores = createPostgresConnectorStores({ pool: f.pool });
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const expiresAt = Date.now() + 600_000;
    await stores.pending.put(state, { companyId: a, connectorId: 'fake-cal', verifier, expiresAt });

    const raw = await withTenant(f.pool, a, (client) => client.query(`SELECT state_hash FROM connector_oauth_pending WHERE company_id = $1`, [a]));
    assert.equal(raw.rows[0].state_hash.trim(), hashState(state), 'only the hash of the state is stored');

    assert.equal(await stores.pending.take(state), null, 'no company, no read');
    assert.equal(await stores.pending.take(state, b), null, 'another company cannot take it');
    const taken = await stores.pending.take(state, a);
    assert.equal(taken.connectorId, 'fake-cal');
    assert.equal(taken.verifier, verifier);
    assert.equal(taken.companyId, a);
    assert.equal(await stores.pending.take(state, a), null, 'a state works once');
  } finally {
    await f.close();
  }
});

test('expired pending connects are removed when a new one starts', { skip: !enabled }, async () => {
  const f = fixture();
  try {
    const a = randomUUID();
    const stores = createPostgresConnectorStores({ pool: f.pool });
    const old = randomBytes(32).toString('base64url');
    await stores.pending.put(old, { companyId: a, connectorId: 'fake-cal', verifier: randomBytes(32).toString('base64url'), expiresAt: Date.now() - 1000 });
    await stores.pending.put(randomBytes(32).toString('base64url'), { companyId: a, connectorId: 'fake-cal', verifier: randomBytes(32).toString('base64url'), expiresAt: Date.now() + 600_000 });
    const count = await withTenant(f.pool, a, (client) => client.query(`SELECT count(*)::int AS n FROM connector_oauth_pending WHERE company_id = $1`, [a]));
    assert.equal(count.rows[0].n, 1);
  } finally {
    await f.close();
  }
});
