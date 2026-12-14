/**
 * scripts/new-plugin-connection.mjs: connects a WordPress plugin, app or connector to the AI workforce, and can make a
 * new capability pack with a safe starter role on one of the five teams.
 * Works on a copy of the repository files it touches, never on the real tree.
 * Run: node --test --experimental-transform-types tests/scripts/new-plugin-connection.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { generate, parseTarget, plan } = await import(pathToFileURL(path.join(REPO, 'scripts', 'new-plugin-connection.mjs')).href);

const COPY = [
  'server/workforce/capabilities',
  'server/workforce/catalogue/roles',
  'server/connectors/bridge/events.ts',
  'server/infrastructure/front-desk/contract.ts',
  'server/workforce/runtime/team.ts',
  'server/services/ai-runtime/types.ts',
];

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-conn-'));
  for (const rel of COPY) fs.cpSync(path.join(REPO, rel), path.join(root, rel), { recursive: true });
  return root;
}

async function loadAll(root) {
  const bust = `?t=${Date.now()}-${Math.random()}`;
  const rolesDir = path.join(root, 'server/workforce/catalogue/roles');
  const roles = [];
  for (const f of fs.readdirSync(rolesDir).filter((x) => x.endsWith('.ts') && !x.startsWith('_'))) {
    roles.push((await import(pathToFileURL(path.join(rolesDir, f)).href + bust)).role);
  }
  const cap = path.join(root, 'server/workforce/capabilities');
  const { CAPABILITY_PACKS } = await import(pathToFileURL(path.join(cap, 'packs/index.ts')).href + bust);
  const { PLUGIN_CONNECTIONS } = await import(pathToFileURL(path.join(cap, 'connections/index.ts')).href + bust);
  const { FUNCTIONAL_TEAMS } = await import(pathToFileURL(path.join(cap, 'teams/index.ts')).href + bust);
  const { validateWorkforceCatalogue } = await import(pathToFileURL(path.join(cap, 'validate.ts')).href);
  const { createPackContext, toolStatusFrom } = await import(pathToFileURL(path.join(cap, 'context.ts')).href);
  const declared = new Set(roles.flatMap((r) => r.tools));
  const ctx = createPackContext({ roles, toolStatus: toolStatusFrom(declared, declared) });
  return { roles, catalogue: { packs: CAPABILITY_PACKS, teams: FUNCTIONAL_TEAMS, connections: PLUGIN_CONNECTIONS }, validateWorkforceCatalogue, ctx };
}

test('targets parse for WordPress, the Front Desk contract, apps and connectors', () => {
  assert.deepEqual(parseTarget('wordpress:woocommerce'), { kind: 'wordpress_plugin', slug: 'woocommerce' });
  assert.deepEqual(parseTarget('wordpress:front-desk:tzfd'), { kind: 'wordpress_plugin', slug: 'front-desk', contract: 'tzfd-ai/1' });
  assert.deepEqual(parseTarget('app:sorted'), { kind: 'app', appId: 'sorted' });
  assert.deepEqual(parseTarget('connector:jobber'), { kind: 'connector', connectorId: 'jobber' });
  assert.throws(() => parseTarget('wordpress:Bad Slug'), /slug/);
  assert.throws(() => parseTarget('ftp:x'), /unknown target/);
  assert.throws(() => parseTarget(undefined), /--target is required/);
});

test('a plugin that brings existing packs is registered and the catalogue stays valid', async () => {
  const root = sandbox();
  generate({ id: 'woocommerce', target: 'wordpress:woocommerce', capabilities: 'invoices-payments,workspace-customers', root });
  const { catalogue, validateWorkforceCatalogue, ctx } = await loadAll(root);
  const conn = catalogue.connections.find((c) => c.id === 'woocommerce');
  assert.deepEqual(conn.target, { kind: 'wordpress_plugin', slug: 'woocommerce' });
  assert.deepEqual(conn.capabilities, ['invoices-payments', 'workspace-customers']);
  assert.equal(conn.releaseState, 'planned');
  assert.deepEqual(validateWorkforceCatalogue(catalogue, ctx).errors, []);
});

test('--new-capability makes a planned pack with a safe starter role on the named team', async () => {
  const root = sandbox();
  const result = generate({ id: 'pool-care', target: 'app:pool-care', newCapability: 'pool-servicing', team: 'operations', root });
  assert.deepEqual(result.capabilities, ['pool-servicing']);
  const { roles, catalogue, validateWorkforceCatalogue, ctx } = await loadAll(root);
  const pack = catalogue.packs.find((p) => p.id === 'pool-servicing');
  assert.deepEqual(pack.primaryTeams, ['operations']);
  assert.equal(pack.recordOwner, 'supercharged');
  assert.equal(pack.assistant.roleId, 'pool-servicing-specialist');
  assert.deepEqual(pack.roles[0].teams, ['operations']);
  const role = roles.find((r) => r.id === 'pool-servicing-specialist');
  assert.deepEqual(role.tools, ['clients.get', 'staff_tasks.create']);
  assert.deepEqual(role.handoffTo, []);
  assert.equal(role.autonomy, 'suggest');
  assert.deepEqual(validateWorkforceCatalogue(catalogue, ctx).errors, []);
});

test('the Front Desk contract target is written through', async () => {
  const root = sandbox();
  generate({ id: 'second-desk', target: 'wordpress:second-desk:tzfd', capabilities: 'scheduling-enquiries', root });
  const { catalogue } = await loadAll(root);
  assert.equal(catalogue.connections.find((c) => c.id === 'second-desk').target.contract, 'tzfd-ai/1');
});

test('bad input is refused before anything is written', () => {
  const root = sandbox();
  const before = fs.readFileSync(path.join(root, 'server/workforce/capabilities/connections/index.ts'), 'utf8');
  assert.throws(() => plan({ id: 'Bad Id', target: 'app:x', capabilities: 'finance', root }), /invalid connection id/);
  assert.throws(() => plan({ id: 'x-plugin', target: 'app:x', root }), /at least one pack/);
  assert.throws(() => plan({ id: 'x-plugin', target: 'app:x', capabilities: 'ghost', root }), /no capability pack "ghost"/);
  assert.throws(() => plan({ id: 'x-plugin', target: 'app:x', capabilities: 'finance,finance', root }), /named once/);
  assert.throws(() => plan({ id: 'front-desk', target: 'app:x', capabilities: 'finance', root }), /already exists/);
  assert.throws(() => plan({ id: 'x-plugin', target: 'app:x', newCapability: 'finance', team: 'sales', root }), /already exists/);
  assert.throws(() => plan({ id: 'x-plugin', target: 'app:x', newCapability: 'x-work', team: 'marketing', root }), /--team must be one of/);
  assert.throws(() => plan({ id: 'x-plugin', target: 'app:x', newCapability: 'x-work', team: 'sales', recordOwner: 'wordpress', root }), /--record-owner/);
  assert.throws(() => plan({ id: 'x-plugin', target: 'app:x', capabilities: 'finance', team: 'sales', root }), /only go with --new-capability/);
  generate({ id: 'dry', target: 'app:dry', capabilities: 'finance', dryRun: true, root });
  assert.equal(fs.readFileSync(path.join(root, 'server/workforce/capabilities/connections/index.ts'), 'utf8'), before);
  assert.equal(fs.existsSync(path.join(root, 'server/workforce/capabilities/connections/dry.ts')), false);
});
