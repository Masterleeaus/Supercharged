/**
 * Capability packs against the real catalogue loader and the real tool handlers (#489, #364).
 * Needs the installed packages (zod), so it runs in CI with npm test.
 * Run: node --test --experimental-transform-types tests/workforce/capability-packs-catalogue.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

for (const method of ['log', 'info', 'warn']) console[method] = () => {};

const { loadRoleCatalogue } = await import('../../server/workforce/catalogue/loader.ts');
const { boundToolIds } = await import('../../server/workforce/capabilities/tool-status.ts');
const { createPackContext, toolStatusFrom } = await import('../../server/workforce/capabilities/context.ts');
const { validateCatalogue, packReadiness, getCapabilityPack, CAPABILITY_PACKS, FUNCTIONAL_TEAMS } = await import('../../server/workforce/capabilities/index.ts');

const catalogue = await loadRoleCatalogue(fileURLToPath(new URL('../../server/workforce/catalogue/roles', import.meta.url)));
const declared = new Set();
for (const role of catalogue.values()) for (const tool of role.tools) declared.add(tool);
const bound = boundToolIds();
const ctx = createPackContext({ roles: catalogue, toolStatus: toolStatusFrom(declared, bound) });

test('the five Front Desk roles load through the catalogue schema', () => {
  for (const id of ['front-desk-enquiry-reception', 'front-desk-booking-coordinator', 'front-desk-callback-follow-up', 'front-desk-quote-intake', 'front-desk-supervisor']) {
    assert.ok(catalogue.has(id), `${id} is missing from the catalogue`);
  }
});

test('the five team leads load through the catalogue schema', () => {
  for (const team of FUNCTIONAL_TEAMS) assert.ok(catalogue.has(team.coordinator), `${team.coordinator} is missing from the catalogue`);
});

test('every team lead uses only tools that have a handler', () => {
  for (const team of FUNCTIONAL_TEAMS) {
    for (const tool of catalogue.get(team.coordinator).tools) assert.ok(bound.has(tool), `${team.coordinator}: ${tool} has no handler`);
  }
});

test('the shipped packs, teams and plugin connections are valid with real handler status', () => {
  const result = validateCatalogue(ctx);
  assert.deepEqual(result.errors, []);
});

test('the Scheduling & Enquiries pack waits only on booking_requests.create', () => {
  const r = packReadiness(getCapabilityPack('scheduling-enquiries'), ctx);
  // The pack is planned, so neither mode is assignable yet; this pins what is left to build.
  assert.deepEqual(r.toolsNotLive, ['booking_requests.create']);
  assert.deepEqual(r.eventsNotLive, []);
});

test('readiness lists every tool with no handler for each pack', () => {
  for (const pack of CAPABILITY_PACKS) {
    const r = packReadiness(pack, ctx);
    for (const tool of r.toolsNotLive) assert.ok(declared.has(tool) && !bound.has(tool), `${pack.id}: ${tool}`);
  }
});
