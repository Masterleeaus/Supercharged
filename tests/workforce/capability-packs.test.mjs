/**
 * The AI workforce (#489): five functional teams, capability packs, plugin connections, validation, readiness,
 * assignment to a company's roster, team delegation and proactive duties on the scheduler.
 * Pure: runs without installed packages.
 * Run: node --test --experimental-transform-types tests/workforce/capability-packs.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const {
  validateCapabilityPack, validateFunctionalTeam, validatePluginConnection, validateWorkforceCatalogue,
  packReadiness, parseEvery, parseAt, teamMemberIds,
} = await import('../../server/workforce/capabilities/validate.ts');
const { planAssignment, applyAssignment, teamAgentId, assistantAgentId, DEFAULT_MAX_RUNS_PER_DAY } = await import('../../server/workforce/capabilities/assign.ts');
const { createProactiveRunner, buildAssignedTeams, firstRunAt, roleSourceFrom } = await import('../../server/workforce/capabilities/proactive.ts');
const { createPackContext, toolStatusFrom } = await import('../../server/workforce/capabilities/context.ts');
const {
  WORKFORCE_CATALOGUE, validateCatalogue, connectionsForTarget, getCapabilityPack, getPluginConnection,
  teamMembers, packsForTeam, catalogueReadiness,
} = await import('../../server/workforce/capabilities/registry.ts');
const { TEAM_IDS } = await import('../../server/workforce/capabilities/types.ts');
const { createScheduler } = await import('../../server/workforce/runtime/scheduler.ts');
const { planDelegation, DEFAULT_TEAM_LIMITS } = await import('../../server/workforce/runtime/team.ts');

// ---------- fixtures ----------

const ROLES = [
  { id: 'sales-lead', tools: ['clients.list'], handoffTo: [], autonomy: 'suggest', channels: ['web'] },
  { id: 'care-lead', tools: ['clients.list'], handoffTo: [], autonomy: 'suggest', channels: ['web'] },
  { id: 'growth-lead', tools: ['clients.list'], handoffTo: [], autonomy: 'suggest', channels: ['web'] },
  { id: 'ops-lead', tools: ['clients.list'], handoffTo: [], autonomy: 'suggest', channels: ['web'] },
  { id: 'fin-lead', tools: ['clients.list'], handoffTo: [], autonomy: 'suggest', channels: ['web'] },
  { id: 'reception', tools: ['clients.get', 'faq.lookup'], handoffTo: [], autonomy: 'auto', channels: ['web', 'chat'] },
  { id: 'booker', tools: ['bookings.list', 'bookings.create'], handoffTo: [], autonomy: 'auto', channels: ['web', 'email'] },
  { id: 'chaser', tools: ['bookings.list', 'messages.draft'], handoffTo: [], autonomy: 'auto', channels: ['email'] },
  { id: 'quoter', tools: ['estimates.list'], handoffTo: [], autonomy: 'auto', channels: ['web'] },
];
const NOT_LIVE = new Set(['bookings.create']);
const declared = new Set(ROLES.flatMap((r) => r.tools));
const bound = new Set([...declared].filter((t) => !NOT_LIVE.has(t)));

function ctx(overrides = {}) {
  return { ...createPackContext({ roles: ROLES, toolStatus: toolStatusFrom(declared, bound) }), ...overrides };
}

const LEADS = { sales: 'sales-lead', 'customer-service': 'care-lead', growth: 'growth-lead', operations: 'ops-lead', 'finance-admin': 'fin-lead' };
const teams = (limits = {}) => TEAM_IDS.map((id) => ({
  id, version: '1.0.0', name: `${id} team`, description: `The ${id} team used by the workforce tests.`, coordinator: LEADS[id],
  ...(limits[id] ? { limits: limits[id] } : {}),
}));

function pack(overrides = {}) {
  return {
    id: 'bookings',
    version: '1.0.0',
    name: 'Bookings',
    description: 'A demo pack with a reception assistant and booking specialists for tests.',
    recordOwner: 'scheduled',
    primaryTeams: ['customer-service', 'operations', 'sales'],
    workload: 'light',
    releaseState: 'available',
    assistant: { roleId: 'reception' },
    roles: [
      { roleId: 'chaser', teams: ['customer-service'], duties: [{ id: 'daily-chase', trigger: { type: 'schedule', every: '1d', at: '09:00' }, task: 'Find bookings with no reply and draft a follow-up.', tools: ['bookings.list'] }] },
      { roleId: 'quoter', teams: ['sales'] },
    ],
    ...overrides,
  };
}

function connection(overrides = {}) {
  return {
    id: 'demo-plugin',
    version: '1.0.0',
    name: 'Demo plugin',
    description: 'A demo WordPress plugin that brings the bookings pack.',
    target: { kind: 'wordpress_plugin', slug: 'demo-plugin' },
    capabilities: ['bookings'],
    releaseState: 'available',
    ...overrides,
  };
}

const catalogue = (packs = [pack()], connections = [connection()], teamLimits = {}) => ({ packs, teams: teams(teamLimits), connections });
const errorsOf = (p, c = ctx()) => validateCapabilityPack(p, c).errors.map((e) => `${e.path}: ${e.message}`);

// ---------- packs ----------

test('parses schedule shapes and local times', () => {
  assert.equal(parseEvery('90m'), 90);
  assert.equal(parseEvery('2h'), 120);
  assert.equal(parseEvery('7d'), 7 * 1440);
  assert.equal(parseEvery('0m'), null);
  assert.equal(parseEvery('1w'), null);
  assert.equal(parseAt('09:30'), 570);
  assert.equal(parseAt('24:00'), null);
});

test('a well-formed pack is valid; a tool with no handler is an error only once the pack is available', () => {
  const withBooker = pack({ roles: [...pack().roles, { roleId: 'booker', teams: ['operations'] }] });
  const available = validateCapabilityPack(withBooker, ctx());
  assert.equal(available.ok, false);
  assert.ok(available.errors.some((e) => /bookings\.create.*no handler/.test(e.message)));
  const planned = validateCapabilityPack({ ...withBooker, releaseState: 'planned' }, ctx());
  assert.equal(planned.ok, true, JSON.stringify(planned.errors));
  assert.ok(planned.warnings.some((w) => /bookings\.create/.test(w.message)));
});

test('the pack format is strict: unknown fields, prices and prompts are refused', () => {
  assert.ok(errorsOf(pack({ price: 29 })).some((e) => /unknown field "price"/.test(e)));
  assert.ok(errorsOf(pack({ assistant: { roleId: 'reception', systemPrompt: 'x' } })).some((e) => /unknown field "systemPrompt"/.test(e)));
  assert.ok(errorsOf(pack({ roles: [{ roleId: 'chaser', teams: ['customer-service'], tools: ['x'] }] })).some((e) => /unknown field "tools"/.test(e)));
  assert.ok(errorsOf(pack({ target: { kind: 'app', appId: 'x' } })).some((e) => /unknown field "target"/.test(e)), 'targets belong to connections');
});

test('a pack names real roles, one of the five teams for each, and a record owner', () => {
  assert.ok(errorsOf(pack({ assistant: { roleId: 'ghost' } })).some((e) => /unknown role "ghost"/.test(e)));
  assert.ok(errorsOf(pack({ roles: [{ roleId: 'ghost', teams: ['sales'] }] })).some((e) => /unknown role "ghost"/.test(e)));
  assert.ok(errorsOf(pack({ roles: [{ roleId: 'chaser', teams: ['marketing'] }] })).some((e) => /not one of sales/.test(e)));
  assert.ok(errorsOf(pack({ roles: [{ roleId: 'chaser', teams: ['growth'] }] })).some((e) => /not one of this pack's primaryTeams/.test(e)));
  assert.ok(errorsOf(pack({ roles: [{ roleId: 'chaser', teams: [] }] })).some((e) => /at least one team/.test(e)));
  assert.ok(errorsOf(pack({ roles: [{ roleId: 'chaser', teams: ['sales'] }, { roleId: 'chaser', teams: ['sales'] }] })).some((e) => /listed twice/.test(e)));
  assert.ok(errorsOf(pack({ primaryTeams: [] })).some((e) => /primaryTeams/.test(e)));
  assert.ok(errorsOf(pack({ recordOwner: 'wordpress' })).some((e) => /recordOwner/.test(e)));
});

test('a planned pack may have no roles yet; an available one may not', () => {
  const empty = { ...pack(), roles: [], assistant: undefined };
  const planned = validateCapabilityPack({ ...empty, releaseState: 'planned' }, ctx());
  assert.equal(planned.ok, true);
  assert.ok(planned.warnings.some((w) => /no roles yet/.test(w.message)));
  assert.ok(errorsOf(empty).some((e) => /no roles yet/.test(e)));
});

test('duties: schedules no faster than an hour, known events, tools from the role, unique ids, no literals', () => {
  const withDuty = (duty, extra = []) => pack({ releaseState: 'planned', roles: [{ roleId: 'chaser', teams: ['customer-service'], duties: [duty] }, ...extra] });
  const base = { id: 'd1', trigger: { type: 'schedule', every: '1h' }, task: 'Check the bookings list.' };
  assert.deepEqual(errorsOf(withDuty(base)), []);
  assert.ok(errorsOf(withDuty({ ...base, trigger: { type: 'schedule', every: '15m' } })).some((e) => /every 60 minutes/.test(e)));
  assert.ok(errorsOf(withDuty({ ...base, trigger: { type: 'schedule', every: '2h', at: '09:00' } })).some((e) => /whole days/.test(e)));
  assert.ok(errorsOf(withDuty({ ...base, trigger: { type: 'event', event: 'tweet.posted' } })).some((e) => /event must be one of/.test(e)));
  assert.ok(errorsOf(withDuty({ ...base, tools: ['bookings.create'] })).some((e) => /not one of chaser's tools/.test(e)));
  assert.ok(errorsOf(withDuty({ ...base, task: 'Email boss@example.com daily' })).some((e) => /address, number, link or key/.test(e)));
  const twice = withDuty(base, [{ roleId: 'quoter', teams: ['sales'], duties: [base] }]);
  assert.ok(errorsOf(twice).some((e) => /used twice/.test(e)));
});

test('a duty on an event that is not raised yet is a warning while planned and an error once available', () => {
  const duty = { id: 'paid', trigger: { type: 'event', event: 'invoice.paid' }, task: 'Thank the customer for paying.' };
  const make = (releaseState) => pack({ releaseState, roles: [{ roleId: 'chaser', teams: ['customer-service'], duties: [duty] }] });
  const planned = validateCapabilityPack(make('planned'), ctx());
  assert.equal(planned.ok, true);
  assert.ok(planned.warnings.some((w) => /invoice\.paid/.test(w.message)));
  assert.ok(errorsOf(make('available')).some((e) => /invoice\.paid/.test(e)));
});

test('pack readiness lists what blocks it', () => {
  const r = packReadiness(pack({ releaseState: 'planned', roles: [{ roleId: 'booker', teams: ['operations'] }] }), ctx());
  assert.equal(r.assignable, false);
  assert.ok(r.blockers.some((b) => /planned/.test(b)));
  assert.deepEqual(r.toolsNotLive, ['bookings.create']);
  assert.equal(packReadiness(pack(), ctx()).assignable, true);
});

// ---------- teams and connections ----------

test('a team is one of the five, led by a real role, with bounded limits', () => {
  const ok = teams()[0];
  assert.equal(validateFunctionalTeam(ok, ctx()).ok, true);
  const errs = (t) => validateFunctionalTeam(t, ctx()).errors.map((e) => e.message).join(' | ');
  assert.match(errs({ ...ok, id: 'marketing' }), /one of sales/);
  assert.match(errs({ ...ok, coordinator: 'ghost' }), /unknown coordinator/);
  assert.match(errs({ ...ok, limits: { maxRunsPerDay: 1000 } }), /maxRunsPerDay/);
  assert.match(errs({ ...ok, limits: { runBudget: { maxTokens: 0, maxToolCalls: 5 } } }), /runBudget/);
  assert.match(errs({ ...ok, members: ['chaser'] }), /unknown field "members"/);
});

test('connections: targets are checked, packs must exist, and an available one needs available packs', () => {
  const packs = [pack(), pack({ id: 'later', releaseState: 'planned' })];
  const errs = (c, x = ctx()) => validatePluginConnection(c, x, packs).errors.map((e) => `${e.path}: ${e.message}`).join(' | ');
  assert.equal(errs(connection()), '');
  assert.equal(errs(connection({ target: { kind: 'app', appId: 'sorted' } })), '');
  assert.match(errs(connection({ target: { kind: 'wordpress_plugin', slug: 'Bad Slug' } })), /target\.slug/);
  assert.match(errs(connection({ target: { kind: 'app', appId: 'Sorted App' } })), /target\.appId/);
  assert.match(errs(connection({ target: { kind: 'ftp' } })), /target\.kind/);
  assert.match(errs(connection({ capabilities: [] })), /capabilities/);
  assert.match(errs(connection({ capabilities: ['ghost'] })), /unknown capability pack "ghost"/);
  assert.match(errs(connection({ capabilities: ['later'] })), /planned pack "later"/);
  assert.equal(errs(connection({ capabilities: ['later'], releaseState: 'planned' })), '');
  const fd = connection({ target: { kind: 'wordpress_plugin', slug: 'front-desk', contract: 'tzfd-ai/1' } });
  assert.equal(errs(fd), '');
  assert.match(errs(fd, ctx({ contractFeatures: { 'assistant.turn': ['faq.read'] } })), /agent\.run/);
});

test('the whole catalogue needs all five teams, unique ids, and no team lead as a specialist', () => {
  assert.deepEqual(validateWorkforceCatalogue(catalogue(), ctx()).errors, []);
  const four = { ...catalogue(), teams: teams().slice(1) };
  assert.ok(validateWorkforceCatalogue(four, ctx()).errors.some((e) => /team "sales" is missing/.test(e)));
  const dup = catalogue([pack(), pack()]);
  assert.ok(validateWorkforceCatalogue(dup, ctx()).errors.some((e) => /duplicate pack id/.test(e)));
  const leadAsSpecialist = catalogue([pack({ roles: [{ roleId: 'sales-lead', teams: ['sales'] }] })]);
  assert.ok(validateWorkforceCatalogue(leadAsSpecialist, ctx()).errors.some((e) => /leads a team/.test(e)));
  assert.ok(validateWorkforceCatalogue(catalogue(), ctx()).warnings.some((w) => /team growth: no pack places a role/.test(w)));
  assert.deepEqual(teamMemberIds('customer-service', [pack()]), ['chaser']);
});

// ---------- assignment ----------

const connected = () => true;
const plan = (input = {}) => planAssignment({
  connection: connection(), mode: 'team', companyId: 'c1', context: ctx(), catalogue: catalogue(), isTargetConnected: connected, ...input,
});

test('assignment refuses a missing company, a bad mode, bad teams and an unconnected target', async () => {
  assert.equal((await plan({ companyId: '' })).reason, 'company_required');
  assert.equal((await plan({ mode: 'swarm' })).reason, 'mode_invalid');
  assert.equal((await plan({ teams: ['marketing'] })).reason, 'teams_invalid');
  assert.equal((await plan({ mode: 'assistant', teams: ['sales'] })).reason, 'teams_invalid');
  assert.equal((await plan({ isTargetConnected: undefined })).reason, 'target_not_connected');
  assert.equal((await plan({ isTargetConnected: () => false })).reason, 'target_not_connected');
});

test('assignment refuses planned connections and packs, teams with no work, and tools that are not live', async () => {
  assert.equal((await plan({ connection: connection({ releaseState: 'planned' }) })).reason, 'connection_planned');
  const plannedPack = catalogue([pack({ releaseState: 'planned' })], [connection({ releaseState: 'planned' })]);
  assert.equal((await plan({ connection: { ...connection(), capabilities: ['bookings'] }, catalogue: { ...plannedPack, connections: [connection()] } })).reason, 'invalid_connection');
  assert.equal((await plan({ teams: ['growth'] })).reason, 'team_not_in_scope');
  const withBooker = catalogue([pack({ roles: [{ roleId: 'booker', teams: ['operations'] }] })]);
  const notLive = await plan({ catalogue: withBooker });
  assert.equal(notLive.ok, false);
  assert.ok(['invalid_connection', 'tools_not_live'].includes(notLive.reason));
  const noAssistant = catalogue([pack({ assistant: undefined })]);
  assert.equal((await plan({ mode: 'assistant', catalogue: noAssistant })).reason, 'no_assistant');
});

test('an Assistant plan holds the pack Assistants, capped at suggest, with no teams or duties', async () => {
  const a = await plan({ mode: 'assistant' });
  assert.equal(a.ok, true);
  assert.deepEqual(a.plan.agents, [{ companyId: 'c1', roleId: 'reception', agentId: 'assistant--reception', teamId: 'assistant', channels: ['web', 'chat'], autonomy: 'suggest' }]);
  assert.deepEqual(a.plan.teams, []);
  assert.deepEqual(a.plan.duties, []);
  assert.equal(a.plan.contractFeature, null);
});

test('a team plan switches on every team the packs give work to, each led by its own lead', async () => {
  const t = await plan();
  assert.equal(t.ok, true);
  assert.deepEqual(t.plan.agents.map((x) => x.agentId), [
    assistantAgentId('reception'),
    'sales--sales-lead', 'sales--quoter',
    'customer-service--care-lead', 'customer-service--chaser',
  ]);
  assert.deepEqual(t.plan.teams.map((x) => x.id), ['team-sales', 'team-customer-service']);
  assert.deepEqual(t.plan.teams[1].members, [{ roleId: 'care-lead', coordinator: true }, { roleId: 'chaser' }]);
  assert.equal(t.plan.duties.length, 1);
  assert.equal(t.plan.duties[0].key, 'bookings:daily-chase');
  assert.equal(t.plan.duties[0].teamId, 'customer-service');
  assert.equal(t.plan.duties[0].agentId, teamAgentId('customer-service', 'chaser'));
  assert.equal(t.plan.limits['customer-service'].maxRunsPerDay, DEFAULT_MAX_RUNS_PER_DAY);
  const onlySales = await plan({ teams: ['sales'] });
  assert.deepEqual(onlySales.plan.teams.map((x) => x.id), ['team-sales']);
  assert.deepEqual(onlySales.plan.duties, [], 'the chaser duty belongs to Customer Service, which is not switched on');
});

test('the team lead can delegate to every specialist the packs place on its team', async () => {
  const { plan: p } = await plan();
  const [sales, care] = buildAssignedTeams(p, roleSourceFrom(ctx()));
  assert.equal(care.coordinator, 'care-lead');
  assert.deepEqual(care.roles['care-lead'].handoffTo, ['chaser']);
  assert.equal(planDelegation(care, [], { id: 'd1', parentId: null, fromRole: 'care-lead', toRole: 'chaser' }, DEFAULT_TEAM_LIMITS).ok, true);
  assert.equal(planDelegation(care, [], { id: 'd2', parentId: null, fromRole: 'care-lead', toRole: 'quoter' }, DEFAULT_TEAM_LIMITS).reason, 'role_not_in_team');
  assert.deepEqual(sales.roles['sales-lead'].handoffTo, ['quoter']);
});

test('a Front Desk contract connection names the feature the site calls', async () => {
  const c = connection({ target: { kind: 'wordpress_plugin', slug: 'front-desk', contract: 'tzfd-ai/1' } });
  assert.equal((await plan({ connection: c, mode: 'assistant' })).plan.contractFeature, 'assistant.turn');
  assert.equal((await plan({ connection: c })).plan.contractFeature, 'agent.run');
});

function fakeRoster() {
  const agents = new Map();
  return {
    agents,
    getAgent: (companyId, agentId) => agents.get(`${companyId}/${agentId}`),
    createAgent: (input) => {
      const agent = { ...input, permissions: [], status: 'active', teamId: input.teamId ?? null };
      agents.set(`${input.companyId}/${input.agentId}`, agent);
      return { ok: true, agent };
    },
    configureAgent: () => ({ ok: false, reason: 'invalid_input', message: 'unused' }),
    setAgentStatus: () => ({ ok: false, reason: 'invalid_input', message: 'unused' }),
    listAgents: (companyId) => [...agents.values()].filter((a) => a.companyId === companyId),
  };
}

test('applying a plan puts agents on the roster once; a second plugin joins the same teams', async () => {
  const roster = fakeRoster();
  const first = await applyAssignment((await plan()).plan, roster);
  assert.equal(first.ok, true);
  assert.equal(first.created.length, 5);
  assert.deepEqual((await applyAssignment((await plan()).plan, roster)).created, []);

  // A second plugin that brings another pack on the Sales team adds its specialist, and reuses the lead.
  const extra = pack({ id: 'more-sales', assistant: undefined, primaryTeams: ['sales'], roles: [{ roleId: 'booker', teams: ['sales'] }] });
  const extraLive = ctx({ toolStatus: () => 'live' });
  const cat = catalogue([pack(), extra], [connection(), connection({ id: 'second', capabilities: ['more-sales'] })]);
  const second = await plan({ connection: cat.connections[1], catalogue: cat, context: extraLive });
  assert.equal(second.ok, true, JSON.stringify(second));
  const applied = await applyAssignment(second.plan, roster);
  assert.deepEqual(applied.created, ['sales--booker']);
  assert.deepEqual(applied.existing, ['sales--sales-lead']);
});

test('applying refuses an agent id held by another role or a retired agent, and creates nothing', async () => {
  const { plan: p } = await plan();
  const roster = fakeRoster();
  roster.agents.set('c1/customer-service--chaser', { companyId: 'c1', agentId: 'customer-service--chaser', roleId: 'other', status: 'active' });
  const conflict = await applyAssignment(p, roster);
  assert.equal(conflict.reason, 'agent_conflict');
  assert.equal(roster.agents.size, 1);
  roster.agents.set('c1/customer-service--chaser', { companyId: 'c1', agentId: 'customer-service--chaser', roleId: 'chaser', status: 'retired' });
  assert.equal((await applyAssignment(p, roster)).reason, 'agent_conflict');
});

// ---------- proactive duties ----------

function fakeEngine() {
  const runs = [];
  return {
    runs,
    async createRun(input) {
      const run = { id: `run-${runs.length + 1}`, team: input.team, budget: input.budget, status: 'queued' };
      runs.push(run);
      return { ok: true, run };
    },
  };
}

test('the first scheduled run lands on the next local time', () => {
  const nowMs = Date.UTC(2026, 11, 14, 20, 0); // 07:00 on 15 Dec in Melbourne (UTC+11)
  assert.equal(firstRunAt(nowMs, '1d', '09:00', 660), Date.UTC(2026, 11, 14, 22, 0));
  assert.equal(firstRunAt(nowMs, '1d', '06:00', 660), Date.UTC(2026, 11, 15, 19, 0));
  assert.equal(firstRunAt(nowMs, '2h', undefined, 660), nowMs + 2 * 3_600_000);
});

test('schedule duties become recurring jobs that queue one-member runs on the scheduler', async () => {
  let now = Date.UTC(2026, 11, 14, 20, 0);
  const { plan: p } = await plan();
  const engine = fakeEngine();
  const queued = [];
  const runner = createProactiveRunner(p, { engine, roles: roleSourceFrom(ctx()), now: () => now, localOffsetMinutes: () => 660, onQueued: (q) => queued.push(q) });
  assert.equal(runner.jobs.length, 1);
  assert.equal(runner.jobs[0].id, 'team-customer-service:bookings:daily-chase');
  assert.equal(runner.jobs[0].intervalMs, 86_400_000);

  const scheduler = createScheduler({ now: () => now, retry: { baseMs: 1000, maxMs: 10_000, maxAttempts: 3 } });
  for (const job of runner.jobs) scheduler.schedule(job);
  await scheduler.tick();
  assert.equal(engine.runs.length, 0, 'nothing runs before 09:00 local');
  now = Date.UTC(2026, 11, 14, 22, 0);
  await scheduler.tick();
  assert.equal(engine.runs.length, 1);
  assert.equal(engine.runs[0].team.coordinator, 'chaser');
  assert.deepEqual(engine.runs[0].team.members, ['chaser']);
  assert.deepEqual(queued[0], {
    companyId: 'c1', connectionId: 'demo-plugin', teamId: 'customer-service', packId: 'bookings', dutyId: 'daily-chase',
    roleId: 'chaser', agentId: 'customer-service--chaser', task: 'Find bookings with no reply and draft a follow-up.',
    tools: ['bookings.list'], trigger: 'schedule', runId: 'run-1',
  });
});

test('event duties run on their event only, and carry a reference, not the event body', async () => {
  const p = pack({ roles: [{ roleId: 'chaser', teams: ['customer-service'], duties: [{ id: 'on-msg', trigger: { type: 'event', event: 'message.received' }, task: 'Draft a reply for a person to check.' }] }] });
  const { plan: pl } = await plan({ catalogue: catalogue([p]) });
  const engine = fakeEngine();
  const queued = [];
  const runner = createProactiveRunner(pl, { engine, roles: roleSourceFrom(ctx()), now: () => 0, onQueued: (q) => queued.push(q) });
  assert.deepEqual(await runner.dispatchEvent('booking.created', 'b1'), []);
  assert.deepEqual(await runner.dispatchEvent('message.received', 'm1'), [{ status: 'queued', runId: 'run-1' }]);
  assert.equal(queued[0].eventRef, 'm1');
  assert.equal(queued[0].trigger, 'message.received');
});

test("each team's daily cap stops its runs for the rest of the local day, then resets", async () => {
  let now = Date.UTC(2026, 11, 14, 0, 0);
  const { plan: p } = await plan({ catalogue: catalogue([pack()], [connection()], { 'customer-service': { maxRunsPerDay: 2 } }) });
  const runner = createProactiveRunner(p, { engine: fakeEngine(), roles: roleSourceFrom(ctx()), now: () => now });
  assert.equal((await runner.runDuty('bookings:daily-chase')).status, 'queued');
  assert.equal((await runner.runDuty('bookings:daily-chase')).status, 'queued');
  assert.deepEqual(await runner.runDuty('bookings:daily-chase'), { status: 'skipped', reason: 'daily_cap' });
  assert.equal(runner.runsToday('customer-service'), 2);
  assert.equal(runner.runsToday('sales'), 0);
  now += 86_400_000;
  assert.equal((await runner.runDuty('bookings:daily-chase')).status, 'queued');
  assert.deepEqual(await runner.runDuty('nope'), { status: 'refused', reason: 'duty_unknown' });
});

test('an Assistant plan has no proactive side', async () => {
  const { plan: p } = await plan({ mode: 'assistant' });
  assert.throws(() => createProactiveRunner(p, { engine: fakeEngine(), roles: roleSourceFrom(ctx()), now: () => 0 }), /Agent Teams/);
});

// ---------- shipped data against the real role files ----------

const rolesDir = fileURLToPath(new URL('../../server/workforce/catalogue/roles/', import.meta.url));
const realRoles = [];
for (const file of readdirSync(rolesDir).filter((f) => f.endsWith('.ts') && !f.startsWith('_'))) {
  realRoles.push((await import(pathToFileURL(rolesDir + file).href)).role);
}
const realDeclared = new Set(realRoles.flatMap((r) => r.tools));
// Structure only: every declared tool counts as live here. Real handler status is checked in capability-packs-catalogue.test.mjs.
const realCtx = createPackContext({ roles: realRoles, toolStatus: toolStatusFrom(realDeclared, realDeclared) });

const NINE = ['workspace-customers', 'scheduling-enquiries', 'quotes-pricing', 'invoices-payments', 'jobs-operations', 'marketing-promotions', 'social-media', 'teams-payroll', 'finance'];

test('the shipped workforce is valid: five teams, nine packs, and every connection', () => {
  const result = validateCatalogue(realCtx);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(WORKFORCE_CATALOGUE.teams.map((t) => t.id), [...TEAM_IDS]);
  assert.deepEqual(WORKFORCE_CATALOGUE.packs.map((p) => p.id).sort(), [...NINE].sort());
  for (const id of TEAM_IDS) assert.ok(teamMembers(id).length > 0, `${id} has specialists`);
});

test('packs follow the issue 489 team mapping', () => {
  const mapping = {
    'workspace-customers': ['sales', 'customer-service'],
    'scheduling-enquiries': ['sales', 'customer-service', 'operations'],
    'quotes-pricing': ['sales', 'finance-admin'],
    'invoices-payments': ['finance-admin'],
    'jobs-operations': ['operations'],
    'marketing-promotions': ['growth'],
    'social-media': ['growth'],
    'teams-payroll': ['operations', 'finance-admin'],
    finance: ['finance-admin'],
  };
  for (const [id, expected] of Object.entries(mapping)) assert.deepEqual([...getCapabilityPack(id).primaryTeams].sort(), [...expected].sort(), id);
  assert.deepEqual(packsForTeam('growth').map((p) => p.id), ['marketing-promotions', 'social-media']);
});

test('everything ships planned; nothing can be switched on until it is built and checked', () => {
  for (const p of WORKFORCE_CATALOGUE.packs) assert.equal(p.releaseState, 'planned', p.id);
  for (const c of WORKFORCE_CATALOGUE.connections) assert.equal(c.releaseState, 'planned', c.id);
  assert.equal(catalogueReadiness(realCtx).filter((r) => r.assignable).length, 0);
});

test('Front Desk keeps its five roles as workflows across teams, not a sixth team', () => {
  const p = getCapabilityPack('scheduling-enquiries');
  const placed = Object.fromEntries(p.roles.map((r) => [r.roleId, [...r.teams]]));
  assert.deepEqual(placed, {
    'front-desk-enquiry-reception': ['customer-service'],
    'front-desk-supervisor': ['customer-service'],
    'front-desk-callback-follow-up': ['customer-service'],
    'front-desk-booking-coordinator': ['operations'],
    'front-desk-quote-intake': ['sales'],
  });
  const fd = getPluginConnection('front-desk');
  assert.equal(fd.target.contract, 'tzfd-ai/1');
  assert.deepEqual(connectionsForTarget({ kind: 'wordpress_plugin', slug: fd.target.slug }).map((c) => c.id), ['front-desk']);
  assert.deepEqual([...getPluginConnection('supercharged').capabilities].sort(), [...NINE].sort());
});

test('no shipped duty gives an agent a customer-send or money tool', () => {
  for (const p of WORKFORCE_CATALOGUE.packs) {
    for (const r of p.roles) {
      for (const d of r.duties ?? []) {
        for (const tool of d.tools ?? []) assert.ok(!/\.send|send_|refund|payment_plans|pay\b/.test(tool), `${p.id}/${d.id} uses ${tool}`);
      }
    }
  }
});
