/**
 * scripts/new-capability-pack.mjs: makes a valid pack (and starter roles) for a WordPress plugin, app or connector.
 * Works on a copy of the repository files it touches, never on the real tree.
 * Run: node --test --experimental-transform-types tests/scripts/new-capability-pack.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { generate, parseTarget, plan } = await import(pathToFileURL(path.join(REPO, 'scripts', 'new-capability-pack.mjs')).href);

const COPY = [
  'server/workforce/capabilities',
  'server/workforce/catalogue/roles',
  'server/connectors/bridge/events.ts',
  'server/infrastructure/front-desk/contract.ts',
  'server/workforce/runtime/team.ts',
  'server/services/ai-runtime/types.ts',
];

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cap-pack-'));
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
  const { validateCapabilityPack } = await import(pathToFileURL(path.join(cap, 'validate.ts')).href);
  const { createPackContext, toolStatusFrom } = await import(pathToFileURL(path.join(cap, 'context.ts')).href);
  const declared = new Set(roles.flatMap((r) => r.tools));
  return { roles, CAPABILITY_PACKS, validateCapabilityPack, ctx: createPackContext({ roles, toolStatus: toolStatusFrom(declared, declared) }) };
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

test('with only a target it makes a pack and three safe starter roles that validate', async () => {
  const root = sandbox();
  generate({ id: 'woo-orders', target: 'wordpress:woocommerce', root });
  const { roles, CAPABILITY_PACKS, validateCapabilityPack, ctx } = await loadAll(root);
  for (const id of ['woo-orders-assistant', 'woo-orders-coordinator', 'woo-orders-worker']) {
    const role = roles.find((r) => r.id === id);
    assert.ok(role, `${id} was not written`);
    assert.deepEqual(role.tools, ['clients.get', 'staff_tasks.create']);
    assert.ok(/\{\{company_name\}\}/.test(role.systemPrompt) && /\{\{vertical\}\}/.test(role.systemPrompt));
  }
  const pack = CAPABILITY_PACKS.find((p) => p.id === 'woo-orders');
  assert.ok(pack, 'pack is registered in packs/index.ts');
  assert.equal(pack.releaseState, 'planned');
  assert.deepEqual(pack.target, { kind: 'wordpress_plugin', slug: 'woocommerce' });
  const result = validateCapabilityPack(pack, ctx);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});

test('it can use existing roles for an app, and an Assistant-only pack', async () => {
  const root = sandbox();
  generate({ id: 'sorted-billing', target: 'app:sorted', assistant: 'invoice-reminder', coordinator: 'invoice-reminder', members: ['payment-reminder'], noAssistant: false, root });
  generate({ id: 'jobber-helper', target: 'connector:jobber', assistant: 'hub-manager', noTeam: true, root });
  const { CAPABILITY_PACKS, validateCapabilityPack, ctx } = await loadAll(root);
  const billing = CAPABILITY_PACKS.find((p) => p.id === 'sorted-billing');
  assert.deepEqual(validateCapabilityPack(billing, ctx).errors, []);
  assert.equal(fs.existsSync(path.join(root, 'server/workforce/catalogue/roles/sorted-billing-worker.ts')), false);
  const helper = CAPABILITY_PACKS.find((p) => p.id === 'jobber-helper');
  assert.equal(helper.team, undefined);
  assert.deepEqual(validateCapabilityPack(helper, ctx).errors, []);
});

test('it refuses bad input and never overwrites, and a dry run writes nothing', () => {
  const root = sandbox();
  assert.throws(() => plan({ id: 'Bad Id', target: 'app:x', root }), /invalid pack id/);
  assert.throws(() => plan({ id: 'scheduling-enquiries', target: 'app:x', root }), /already exists/);
  assert.throws(() => plan({ id: 'x-pack', target: 'app:x', assistant: 'ghost-role', root }), /no catalogue role/);
  assert.throws(() => plan({ id: 'x-pack', target: 'app:x', noAssistant: true, noTeam: true, root }), /Assistant, a Team, or both/);
  assert.throws(() => plan({ id: 'x-pack', target: 'app:x', coordinator: 'hub-manager', members: ['hub-manager'], root }), /cannot also be/);
  const before = fs.readFileSync(path.join(root, 'server/workforce/capabilities/packs/index.ts'), 'utf8');
  generate({ id: 'dry-pack', target: 'app:sorted', dryRun: true, root });
  assert.equal(fs.readFileSync(path.join(root, 'server/workforce/capabilities/packs/index.ts'), 'utf8'), before);
  assert.equal(fs.existsSync(path.join(root, 'server/workforce/capabilities/packs/dry-pack.ts')), false);
});
