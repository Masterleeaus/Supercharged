/**
 * The three MVP Agent Teams plan (#489): Sales, Operations and Finance Administration.
 * Pure: runs without installed packages.
 * Run: node --test --experimental-transform-types tests/workforce/mvp-teams.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const { CAPABILITY_PACKS } = await import('../../server/workforce/capabilities/packs/index.ts');
const {
  MVP_TEAM_IDS, MVP_TEAM_DUTIES, MVP_TOOL_SOURCES, validateMvpTeamPlan, deferredMvpTeamDuties, mvpTeamReadiness,
} = await import('../../server/workforce/capabilities/mvp-teams.ts');

const ALL_TOOLS = Object.keys(MVP_TOOL_SOURCES).sort();
const allLive = () => 'live';

test('MVP teams are exactly Sales, Operations and Finance Administration', () => {
  assert.deepEqual([...MVP_TEAM_IDS], ['sales', 'operations', 'finance-admin']);
  for (const team of MVP_TEAM_IDS) assert.ok(MVP_TEAM_DUTIES.some((d) => d.team === team), team);
  assert.ok(MVP_TEAM_DUTIES.every((d) => MVP_TEAM_IDS.includes(d.team)));
});

test('the plan matches the real capability packs', () => {
  assert.deepEqual(validateMvpTeamPlan(CAPABILITY_PACKS), []);
});

test('the plan and its sources are frozen', () => {
  assert.ok(Object.isFrozen(MVP_TEAM_DUTIES));
  assert.ok(MVP_TEAM_DUTIES.every((d) => Object.isFrozen(d) && Object.isFrozen(d.tools)));
  assert.ok(Object.isFrozen(MVP_TOOL_SOURCES));
});

test('duties left out of MVP are listed, so a new duty forces a decision', () => {
  assert.deepEqual(deferredMvpTeamDuties(CAPABILITY_PACKS), [
    'finance/stock-reorder-suggestions/weekly-reorder (finance-admin)',
    'finance/supplier-bill-check/weekly-bill-check (finance-admin)',
    'jobs-operations/trades-parts-and-materials-check/daily-parts-check (operations)',
    'teams-payroll/compliance-expiry-tracker/weekly-expiry-check (operations)',
    'teams-payroll/timesheet-check/weekly-timesheet-check (finance-admin)',
    'workspace-customers/new-customer-onboarding/welcome-new-customers (sales)',
  ]);
});

test('validation catches a plan that drifts from the packs', () => {
  const base = MVP_TEAM_DUTIES[0];
  const errs = (duties, sources = MVP_TOOL_SOURCES) => validateMvpTeamPlan(CAPABILITY_PACKS, duties, sources);
  assert.match(errs([{ ...base, tools: ['estimates.list'] }]).join('\n'), /tools differ from the pack/);
  assert.match(errs([{ ...base, team: 'operations' }]).join('\n'), /role does not work on team operations/);
  assert.match(errs([{ ...base, team: 'growth' }]).join('\n'), /not an MVP team/);
  assert.match(errs([{ ...base, dutyId: 'nope' }]).join('\n'), /no such duty/);
  assert.match(errs([...MVP_TEAM_DUTIES, base]).join('\n'), /listed twice/);
  const { 'payments.list': _dropped, ...missing } = MVP_TOOL_SOURCES;
  assert.match(errs(MVP_TEAM_DUTIES, missing).join('\n'), /payments\.list has no canonical source/);
  const extra = { ...MVP_TOOL_SOURCES, 'inventory.list': { kind: 'read', canonical: 'x', binding: 'canonical', current: 'x' } };
  assert.match(errs(MVP_TEAM_DUTIES, extra).join('\n'), /inventory\.list: no MVP duty uses it/);
  assert.match(errs(MVP_TEAM_DUTIES.filter((d) => d.team !== 'sales')).join('\n'), /team sales: no MVP duty/);
});

test('no MVP duty sends a customer message or moves money', () => {
  for (const tool of ALL_TOOLS) {
    assert.doesNotMatch(tool, /\.send|payment_plans|refund|charge/, tool);
    assert.ok(['read', 'draft', 'task'].includes(MVP_TOOL_SOURCES[tool].kind), tool);
  }
});

test('today: nothing is ready until tenant-pinned checks pass, and every tool is listed to finish', () => {
  const r = mvpTeamReadiness(allLive, new Set());
  assert.ok(r.teams.every((t) => !t.ready));
  assert.deepEqual(r.toolsToFinish.map((t) => t.tool), ALL_TOOLS);
  assert.ok(r.toolsToFinish.every((t) => t.reasons.includes('tenant_check_pending')));
});

test('with tenant checks passed, all three teams are ready: every MVP tool reads or writes canonical records', () => {
  const r = mvpTeamReadiness(allLive, new Set(ALL_TOOLS));
  const byTeam = Object.fromEntries(r.teams.map((t) => [t.team, t]));
  assert.deepEqual(Object.fromEntries(r.teams.map((t) => [t.team, t.ready])), { sales: true, operations: true, 'finance-admin': true });
  assert.deepEqual(r.toolsToFinish, []);
  for (const duty of byTeam.operations.duties) assert.deepEqual(duty.blockers, [], duty.key);
  assert.ok(ALL_TOOLS.every((tool) => MVP_TOOL_SOURCES[tool].binding === 'canonical'), 'no legacy binding left');
  // A tool put back on a legacy source blocks its team again.
  const legacy = { ...MVP_TOOL_SOURCES, 'availability.read': { ...MVP_TOOL_SOURCES['availability.read'], binding: 'legacy' } };
  const back = mvpTeamReadiness(allLive, new Set(ALL_TOOLS), MVP_TEAM_DUTIES, legacy);
  assert.deepEqual(back.toolsToFinish, [{ tool: 'availability.read', reasons: ['legacy_source'] }]);
  assert.equal(back.teams.find((t) => t.team === 'operations').ready, false);
});

test('a team is ready only when every duty is: canonical, live and tenant-checked', () => {
  const canonical = Object.fromEntries(ALL_TOOLS.map((t) => [t, { ...MVP_TOOL_SOURCES[t], binding: 'canonical' }]));
  const r = mvpTeamReadiness(allLive, new Set(ALL_TOOLS), MVP_TEAM_DUTIES, canonical);
  assert.ok(r.teams.every((t) => t.ready));
  assert.deepEqual(r.toolsToFinish, []);

  const notLive = mvpTeamReadiness((id) => (id === 'staff_tasks.create' ? 'not_implemented' : 'live'), new Set(ALL_TOOLS), MVP_TEAM_DUTIES, canonical);
  const byTeam = Object.fromEntries(notLive.teams.map((t) => [t.team, t.ready]));
  assert.deepEqual(byTeam, { sales: false, operations: false, 'finance-admin': false });
  assert.deepEqual(notLive.toolsToFinish, [{ tool: 'staff_tasks.create', reasons: ['no_live_handler'] }]);

  const noSource = { ...canonical, 'estimates.list': { ...canonical['estimates.list'], binding: 'none' } };
  const r2 = mvpTeamReadiness(allLive, new Set(ALL_TOOLS), MVP_TEAM_DUTIES, noSource);
  assert.deepEqual(r2.toolsToFinish, [{ tool: 'estimates.list', reasons: ['no_source'] }]);
  assert.equal(r2.teams.find((t) => t.team === 'sales').ready, false);
  assert.equal(r2.teams.find((t) => t.team === 'operations').ready, true);
});

test('readiness results are frozen', () => {
  const r = mvpTeamReadiness(allLive, new Set());
  assert.ok(Object.isFrozen(r) && Object.isFrozen(r.teams) && Object.isFrozen(r.toolsToFinish));
  assert.ok(r.teams.every((t) => Object.isFrozen(t) && Object.isFrozen(t.duties)));
});
