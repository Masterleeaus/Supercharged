/**
 * Capability packs (#489): the pack format, validation, readiness, assignment to a company's roster, and proactive
 * duties on the scheduler. Pure: runs without installed packages.
 * Run: node --test --experimental-transform-types tests/workforce/capability-packs.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { validateCapabilityPack, packReadiness, parseEvery, parseAt, reachableFrom } = await import('../../server/workforce/capabilities/validate.ts');
const { planAssignment, applyAssignment, packAgentId, DEFAULT_MAX_RUNS_PER_DAY } = await import('../../server/workforce/capabilities/assign.ts');
const { createProactiveTeam, firstRunAt, roleSourceFrom } = await import('../../server/workforce/capabilities/proactive.ts');
const { createPackContext, toolStatusFrom } = await import('../../server/workforce/capabilities/context.ts');
const { validateCatalogue, packsForTarget, getCapabilityPack, catalogueReadiness } = await import('../../server/workforce/capabilities/registry.ts');
const { CAPABILITY_PACKS } = await import('../../server/workforce/capabilities/packs/index.ts');
const { createScheduler } = await import('../../server/workforce/runtime/scheduler.ts');

// ---------- fixtures ----------

const ROLES = [
  { id: 'reception', tools: ['clients.get', 'faq.lookup'], handoffTo: ['lead'], autonomy: 'auto', channels: ['web', 'chat'] },
  { id: 'lead', tools: ['staff_tasks.create'], handoffTo: ['booker', 'chaser'], autonomy: 'suggest', channels: ['web'] },
  { id: 'booker', tools: ['bookings.list', 'bookings.create'], handoffTo: ['lead'], autonomy: 'auto', channels: ['web', 'email'] },
  { id: 'chaser', tools: ['bookings.list', 'messages.draft'], handoffTo: [], autonomy: 'auto', channels: ['email'] },
  { id: 'loner', tools: ['reports.read'], handoffTo: [], autonomy: 'suggest', channels: ['web'] },
];
const NOT_LIVE = new Set(['bookings.create']);
const declared = new Set(ROLES.flatMap((r) => r.tools));
const bound = new Set([...declared].filter((t) => !NOT_LIVE.has(t)));

function ctx(overrides = {}) {
  return { ...createPackContext({ roles: ROLES, toolStatus: toolStatusFrom(declared, bound) }), ...overrides };
}

function pack(overrides = {}) {
  return {
    id: 'demo-pack',
    version: '1.0.0',
    name: 'Demo pack',
    description: 'A demo pack with an assistant and a team for tests.',
    target: { kind: 'app', appId: 'sorted' },
    workload: 'light',
    releaseState: 'available',
    assistant: { roleId: 'reception' },
    team: {
      coordinator: 'lead',
      members: [
        { roleId: 'chaser', duties: [{ id: 'daily-chase', trigger: { type: 'schedule', every: '1d', at: '09:00' }, task: 'Find bookings with no reply and draft a follow-up.', tools: ['bookings.list'] }] },
        { roleId: 'booker', duties: [{ id: 'on-booking', trigger: { type: 'event', event: 'booking.created' }, task: 'Check the new booking for missing details.' }] },
      ],
    },
    ...overrides,
  };
}

const errorsOf = (p, c = ctx()) => validateCapabilityPack(p, c).errors.map((e) => `${e.path}: ${e.message}`);

// ---------- format and validation ----------

test('parses schedule shapes and local times', () => {
  assert.equal(parseEvery('15m'), 15);
  assert.equal(parseEvery('2h'), 120);
  assert.equal(parseEvery('7d'), 7 * 1440);
  assert.equal(parseEvery('0m'), null);
  assert.equal(parseEvery('1w'), null);
  assert.equal(parseAt('09:30'), 570);
  assert.equal(parseAt('24:00'), null);
});

test('a well-formed pack is valid; a tool with no handler is an error only once the pack is available', () => {
  const available = validateCapabilityPack(pack(), ctx());
  assert.equal(available.ok, false);
  assert.ok(available.errors.some((e) => /bookings\.create.*no handler/.test(e.message)));
  const planned = validateCapabilityPack(pack({ releaseState: 'planned' }), ctx());
  assert.equal(planned.ok, true, JSON.stringify(planned.errors));
  assert.ok(planned.warnings.some((w) => /bookings\.create/.test(w.message)));
});

test('the format is strict: unknown fields, prices and prompts are refused', () => {
  assert.ok(errorsOf(pack({ price: 29 })).some((e) => /unknown field "price"/.test(e)));
  assert.ok(errorsOf(pack({ assistant: { roleId: 'reception', systemPrompt: 'x' } })).some((e) => /unknown field "systemPrompt"/.test(e)));
  const team = pack().team;
  assert.ok(errorsOf(pack({ team: { ...team, tools: ['x'] } })).some((e) => /unknown field "tools"/.test(e)));
});

test('a pack needs an assistant or a team, and every role must exist', () => {
  assert.ok(errorsOf(pack({ assistant: undefined, team: undefined })).some((e) => /assistant, a team, or both/.test(e)));
  assert.ok(errorsOf(pack({ assistant: { roleId: 'ghost' } })).some((e) => /unknown role "ghost"/.test(e)));
  assert.ok(errorsOf(pack({ team: { ...pack().team, coordinator: 'ghost' } })).some((e) => /unknown coordinator/.test(e)));
});

test('targets: WordPress slugs, app ids and connector ids are checked', () => {
  assert.deepEqual(errorsOf(pack({ releaseState: 'planned', target: { kind: 'wordpress_plugin', slug: 'woocommerce' } })), []);
  assert.ok(errorsOf(pack({ target: { kind: 'wordpress_plugin', slug: 'Bad Slug' } })).some((e) => /target\.slug/.test(e)));
  assert.ok(errorsOf(pack({ target: { kind: 'app', appId: 'Sorted App' } })).some((e) => /target\.appId/.test(e)));
  assert.ok(errorsOf(pack({ target: { kind: 'ftp' } })).some((e) => /target\.kind/.test(e)));
});

test('a Front Desk contract target needs the contract features for each mode', () => {
  const target = { kind: 'wordpress_plugin', slug: 'front-desk', contract: 'tzfd-ai/1' };
  assert.deepEqual(errorsOf(pack({ releaseState: 'planned', target })), []);
  const noAgentRun = ctx({ contractFeatures: { 'assistant.turn': ['faq.read'] } });
  assert.ok(errorsOf(pack({ target }), noAgentRun).some((e) => /agent\.run/.test(e)));
});

test('duties: schedules no faster than 15 minutes, known events, tools from the member role, unique ids', () => {
  const withDuty = (duty) => pack({ releaseState: 'planned', team: { coordinator: 'lead', members: [{ roleId: 'chaser', duties: [duty] }] } });
  const base = { id: 'd1', trigger: { type: 'schedule', every: '1h' }, task: 'Check the bookings list.' };
  assert.deepEqual(errorsOf(withDuty(base)), []);
  assert.ok(errorsOf(withDuty({ ...base, trigger: { type: 'schedule', every: '5m' } })).some((e) => /every 15 minutes/.test(e)));
  assert.ok(errorsOf(withDuty({ ...base, trigger: { type: 'schedule', every: '2h', at: '09:00' } })).some((e) => /whole days/.test(e)));
  assert.ok(errorsOf(withDuty({ ...base, trigger: { type: 'event', event: 'tweet.posted' } })).some((e) => /event must be one of/.test(e)));
  assert.ok(errorsOf(withDuty({ ...base, tools: ['bookings.create'] })).some((e) => /not one of chaser's tools/.test(e)));
  assert.ok(errorsOf(withDuty({ ...base, task: 'Email boss@example.com daily' })).some((e) => /address, number, link or key/.test(e)));
  const twice = pack({ releaseState: 'planned', team: { coordinator: 'lead', members: [
    { roleId: 'chaser', duties: [base] }, { roleId: 'booker', duties: [base] }] } });
  assert.ok(errorsOf(twice).some((e) => /used twice/.test(e)));
});

test('a duty on an event that is not raised yet is a warning while planned and an error once available', () => {
  const duty = { id: 'paid', trigger: { type: 'event', event: 'invoice.paid' }, task: 'Thank the customer for paying.' };
  const make = (releaseState) => pack({ releaseState, assistant: undefined, team: { coordinator: 'lead', members: [{ roleId: 'chaser', duties: [duty] }] } });
  const planned = validateCapabilityPack(make('planned'), ctx());
  assert.equal(planned.ok, true);
  assert.ok(planned.warnings.some((w) => /invoice\.paid/.test(w.message)));
  assert.ok(errorsOf(make('available')).some((e) => /invoice\.paid/.test(e)));
});

test('reach: a member the coordinator cannot delegate to must have duties of its own', () => {
  assert.deepEqual([...reachableFrom('lead', ['booker', 'chaser', 'loner'], ctx().getRole)].sort(), ['booker', 'chaser']);
  const idle = pack({ releaseState: 'planned', team: { coordinator: 'lead', members: [{ roleId: 'loner' }] } });
  assert.ok(errorsOf(idle).some((e) => /would never work/.test(e)));
  const busy = pack({ releaseState: 'planned', team: { coordinator: 'lead', members: [{ roleId: 'loner', duties: [
    { id: 'r', trigger: { type: 'schedule', every: '1d' }, task: 'Read the weekly report.' }] }] } });
  const result = validateCapabilityPack(busy, ctx());
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some((w) => /only does its own duties/.test(w.message)));
});

test('limits are bounded', () => {
  const team = pack().team;
  assert.ok(errorsOf(pack({ team: { ...team, limits: { maxRunsPerDay: 1000 } } })).some((e) => /maxRunsPerDay/.test(e)));
  assert.ok(errorsOf(pack({ team: { ...team, limits: { runBudget: { maxTokens: 0, maxToolCalls: 5 } } } })).some((e) => /runBudget/.test(e)));
});

test('readiness says, per mode, what blocks a pack', () => {
  const r = packReadiness(pack({ releaseState: 'planned' }), ctx());
  assert.equal(r.assignable, false);
  assert.ok(r.blockers.some((b) => /planned/.test(b)));
  assert.deepEqual(r.toolsNotLive, ['bookings.create']);
  const noBooker = pack({ team: { coordinator: 'lead', members: [pack().team.members[0]] } });
  const ready = packReadiness(noBooker, ctx());
  assert.deepEqual(ready.modes, { assistant: true, team: true });
});

// ---------- assignment ----------

const connected = () => true;
const readyPack = () => pack({ team: { coordinator: 'lead', members: [pack().team.members[0]] } });

test('assignment refuses a missing company, a bad mode, a planned pack and an unconnected target', async () => {
  const c = ctx();
  assert.equal((await planAssignment({ pack: readyPack(), mode: 'team', companyId: '', context: c, isTargetConnected: connected })).reason, 'company_required');
  assert.equal((await planAssignment({ pack: readyPack(), mode: 'swarm', companyId: 'c1', context: c, isTargetConnected: connected })).reason, 'mode_invalid');
  assert.equal((await planAssignment({ pack: { ...readyPack(), releaseState: 'planned' }, mode: 'team', companyId: 'c1', context: c, isTargetConnected: connected })).reason, 'pack_planned');
  assert.equal((await planAssignment({ pack: readyPack(), mode: 'team', companyId: 'c1', context: c })).reason, 'target_not_connected');
  assert.equal((await planAssignment({ pack: readyPack(), mode: 'team', companyId: 'c1', context: c, isTargetConnected: () => false })).reason, 'target_not_connected');
});

test('assignment refuses a mode the pack lacks and a team whose tools are not live', async () => {
  const c = ctx();
  const assistantOnly = { ...readyPack(), team: undefined };
  assert.equal((await planAssignment({ pack: assistantOnly, mode: 'team', companyId: 'c1', context: c, isTargetConnected: connected })).reason, 'mode_not_in_pack');
  const withBooker = pack();
  const notLive = await planAssignment({ pack: { ...withBooker }, mode: 'team', companyId: 'c1', context: c, isTargetConnected: connected });
  assert.equal(notLive.ok, false);
  assert.ok(['invalid_pack', 'tools_not_live'].includes(notLive.reason));
});

test('an Assistant plan holds one agent capped at suggest; a Team plan adds the coordinator, members and duties', async () => {
  const c = ctx();
  const a = await planAssignment({ pack: readyPack(), mode: 'assistant', companyId: 'c1', context: c, isTargetConnected: connected });
  assert.equal(a.ok, true);
  assert.equal(a.plan.agents.length, 1);
  assert.deepEqual(a.plan.agents[0], { companyId: 'c1', roleId: 'reception', agentId: 'demo-pack--reception', teamId: 'pack-demo-pack', channels: ['web', 'chat'], autonomy: 'suggest' });
  assert.equal(a.plan.team, null);
  assert.deepEqual(a.plan.duties, []);

  const t = await planAssignment({ pack: readyPack(), mode: 'team', companyId: 'c1', context: c, isTargetConnected: connected });
  assert.equal(t.ok, true);
  assert.deepEqual(t.plan.agents.map((x) => x.roleId), ['reception', 'lead', 'chaser']);
  assert.deepEqual(t.plan.team.members, [{ roleId: 'lead', coordinator: true }, { roleId: 'chaser' }]);
  assert.equal(t.plan.duties.length, 1);
  assert.equal(t.plan.duties[0].agentId, packAgentId('demo-pack', 'chaser'));
  assert.equal(t.plan.limits.maxRunsPerDay, DEFAULT_MAX_RUNS_PER_DAY);
  assert.equal(t.plan.contractFeature, null);
});

test('a Front Desk contract pack names the feature the site calls', async () => {
  const p = { ...readyPack(), target: { kind: 'wordpress_plugin', slug: 'front-desk', contract: 'tzfd-ai/1' } };
  const a = await planAssignment({ pack: p, mode: 'assistant', companyId: 'c1', context: ctx(), isTargetConnected: connected });
  const t = await planAssignment({ pack: p, mode: 'team', companyId: 'c1', context: ctx(), isTargetConnected: connected });
  assert.equal(a.plan.contractFeature, 'assistant.turn');
  assert.equal(t.plan.contractFeature, 'agent.run');
});

function fakeRoster() {
  const agents = new Map();
  return {
    agents,
    getAgent: (companyId, agentId) => agents.get(`${companyId}/${agentId}`),
    createAgent: (input) => {
      if (input.roleId === 'refuse-me') return { ok: false, reason: 'invalid_input', message: 'no' };
      const agent = { ...input, permissions: [], status: 'active', teamId: input.teamId ?? null };
      agents.set(`${input.companyId}/${input.agentId}`, agent);
      return { ok: true, agent };
    },
    configureAgent: () => ({ ok: false, reason: 'invalid_input', message: 'unused' }),
    setAgentStatus: () => ({ ok: false, reason: 'invalid_input', message: 'unused' }),
    listAgents: (companyId) => [...agents.values()].filter((a) => a.companyId === companyId),
  };
}

test('applying a plan puts the agents on the roster once, and twice is safe', async () => {
  const { plan } = await planAssignment({ pack: readyPack(), mode: 'team', companyId: 'c1', context: ctx(), isTargetConnected: connected });
  const roster = fakeRoster();
  const first = await applyAssignment(plan, roster);
  assert.deepEqual(first, { ok: true, created: ['demo-pack--reception', 'demo-pack--lead', 'demo-pack--chaser'], existing: [] });
  const second = await applyAssignment(plan, roster);
  assert.deepEqual(second, { ok: true, created: [], existing: ['demo-pack--reception', 'demo-pack--lead', 'demo-pack--chaser'] });
});

test('applying refuses an agent id held by another role or a retired agent, and creates nothing', async () => {
  const { plan } = await planAssignment({ pack: readyPack(), mode: 'team', companyId: 'c1', context: ctx(), isTargetConnected: connected });
  const roster = fakeRoster();
  roster.agents.set('c1/demo-pack--chaser', { companyId: 'c1', agentId: 'demo-pack--chaser', roleId: 'other', status: 'active' });
  const conflict = await applyAssignment(plan, roster);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.reason, 'agent_conflict');
  assert.equal(roster.agents.size, 1);
  roster.agents.set('c1/demo-pack--chaser', { companyId: 'c1', agentId: 'demo-pack--chaser', roleId: 'chaser', status: 'retired' });
  assert.equal((await applyAssignment(plan, roster)).reason, 'agent_conflict');
});

// ---------- proactive duties ----------

function fakeEngine() {
  const runs = [];
  return {
    runs,
    async createRun(input) {
      if (input.companyId === 'bad') return { ok: false, reason: 'company_id_invalid', run: null };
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
  const { plan } = await planAssignment({ pack: readyPack(), mode: 'team', companyId: 'c1', context: ctx(), isTargetConnected: connected });
  const engine = fakeEngine();
  const queued = [];
  const team = createProactiveTeam(plan, { engine, roles: roleSourceFrom(ctx()), now: () => now, localOffsetMinutes: () => 660, onQueued: (q) => queued.push(q) });
  assert.equal(team.jobs.length, 1);
  assert.equal(team.jobs[0].kind, 'recurring');
  assert.equal(team.jobs[0].intervalMs, 86_400_000);

  const scheduler = createScheduler({ now: () => now, retry: { baseMs: 1000, maxMs: 10_000, maxAttempts: 3 } });
  for (const job of team.jobs) scheduler.schedule(job);
  await scheduler.tick();
  assert.equal(engine.runs.length, 0, 'nothing runs before 09:00 local');
  now = Date.UTC(2026, 11, 14, 22, 0);
  await scheduler.tick();
  assert.equal(engine.runs.length, 1);
  assert.equal(engine.runs[0].team.coordinator, 'chaser');
  assert.deepEqual(engine.runs[0].team.members, ['chaser']);
  assert.deepEqual(engine.runs[0].budget, plan.limits.runBudget);
  assert.equal(queued[0].dutyId, 'daily-chase');
  assert.equal(queued[0].task, 'Find bookings with no reply and draft a follow-up.');
  assert.equal(queued[0].runId, 'run-1');
});

test('event duties run on their event only, and carry a reference, not the event body', async () => {
  const p = pack({ releaseState: 'available', team: { coordinator: 'lead', members: [
    { roleId: 'chaser', duties: [{ id: 'on-msg', trigger: { type: 'event', event: 'message.received' }, task: 'Draft a reply for a person to check.' }] }] } });
  const plan = (await planAssignment({ pack: p, mode: 'team', companyId: 'c1', context: ctx(), isTargetConnected: connected })).plan;
  const engine = fakeEngine();
  const queued = [];
  const team = createProactiveTeam(plan, { engine, roles: roleSourceFrom(ctx()), now: () => 0, onQueued: (q) => queued.push(q) });
  assert.deepEqual(await team.dispatchEvent('booking.created', 'b1'), []);
  const out = await team.dispatchEvent('message.received', 'm1');
  assert.deepEqual(out, [{ status: 'queued', runId: 'run-1' }]);
  assert.equal(queued[0].eventRef, 'm1');
  assert.equal(queued[0].trigger, 'message.received');
});

test('the daily cap stops runs for the rest of the local day, then resets', async () => {
  let now = Date.UTC(2026, 11, 14, 0, 0);
  const p = readyPack();
  p.team = { ...p.team, limits: { maxRunsPerDay: 2 } };
  const plan = (await planAssignment({ pack: p, mode: 'team', companyId: 'c1', context: ctx(), isTargetConnected: connected })).plan;
  const engine = fakeEngine();
  const team = createProactiveTeam(plan, { engine, roles: roleSourceFrom(ctx()), now: () => now });
  assert.equal((await team.runDuty('daily-chase')).status, 'queued');
  assert.equal((await team.runDuty('daily-chase')).status, 'queued');
  assert.deepEqual(await team.runDuty('daily-chase'), { status: 'skipped', reason: 'daily_cap' });
  assert.equal(team.runsToday(), 2);
  now += 86_400_000;
  assert.equal((await team.runDuty('daily-chase')).status, 'queued');
  assert.deepEqual(await team.runDuty('nope'), { status: 'refused', reason: 'duty_unknown' });
});

test('an Assistant plan has no proactive side', async () => {
  const plan = (await planAssignment({ pack: readyPack(), mode: 'assistant', companyId: 'c1', context: ctx(), isTargetConnected: connected })).plan;
  assert.throws(() => createProactiveTeam(plan, { engine: fakeEngine(), roles: roleSourceFrom(ctx()), now: () => 0 }), /Agent Team/);
});

// ---------- shipped packs against the real role files ----------

const rolesDir = fileURLToPath(new URL('../../server/workforce/catalogue/roles/', import.meta.url));
const realRoles = [];
for (const file of readdirSync(rolesDir).filter((f) => f.endsWith('.ts') && !f.startsWith('_'))) {
  realRoles.push((await import(pathToFileURL(rolesDir + file).href)).role);
}
const realDeclared = new Set(realRoles.flatMap((r) => r.tools));
// Structure only: every declared tool counts as live here. Real handler status is checked in capability-packs-catalogue.test.mjs.
const realCtx = createPackContext({ roles: realRoles, toolStatus: toolStatusFrom(realDeclared, realDeclared) });

test('every shipped pack is valid against the real role catalogue, with unique ids', () => {
  const result = validateCatalogue(realCtx);
  assert.deepEqual(result.errors, []);
  assert.ok(CAPABILITY_PACKS.length >= 8);
});

// The nine website plugins less Social Media Manager, which has no roles or social connector yet (#489 task 9).
const WEBSITE_PLUGINS = ['scheduling-enquiries', 'workspace-customers', 'quotes-pricing', 'invoices-payments', 'jobs-operations', 'marketing-promotions', 'teams-payroll', 'finance-manager'];

test('the shipped packs cover the website plugin catalogue, all planned until switched on', () => {
  const ids = CAPABILITY_PACKS.map((p) => p.id).sort();
  for (const id of WEBSITE_PLUGINS) {
    assert.ok(ids.includes(id), `missing pack ${id}`);
  }
  for (const p of CAPABILITY_PACKS) {
    assert.equal(p.releaseState, 'planned', `${p.id} is switched on; check its readiness first`);
  }
  for (const id of ids.filter((x) => WEBSITE_PLUGINS.includes(x))) {
    const p = getCapabilityPack(id);
    assert.ok(p.assistant && p.team, `${p.id} offers both an Assistant and an Agent Team, as the website says`);
  }
});

test('the Front Desk pack uses the tzfd-ai/1 contract and its five front-desk roles', () => {
  const p = getCapabilityPack('scheduling-enquiries');
  assert.equal(p.target.contract, 'tzfd-ai/1');
  assert.equal(p.assistant.roleId, 'front-desk-enquiry-reception');
  assert.equal(p.team.coordinator, 'front-desk-supervisor');
  assert.deepEqual(p.team.members.map((m) => m.roleId).sort(), ['front-desk-booking-coordinator', 'front-desk-callback-follow-up', 'front-desk-quote-intake']);
  assert.deepEqual(packsForTarget({ kind: 'wordpress_plugin', slug: p.target.slug }).map((x) => x.id), ['scheduling-enquiries']);
  // The Front Desk coordinator reaches every member, so nothing waits only on its own duties.
  assert.deepEqual(validateCapabilityPack(p, realCtx).warnings.filter((w) => /delegate/.test(w.message)), []);
});

test('no shipped pack gives an agent a customer-send or money tool through a duty', () => {
  for (const p of CAPABILITY_PACKS) {
    for (const m of p.team?.members ?? []) {
      for (const d of m.duties ?? []) {
        for (const tool of d.tools ?? []) assert.ok(!/\.send|send_|refund|payment_plans|pay\b/.test(tool), `${p.id}/${d.id} uses ${tool}`);
      }
    }
  }
  assert.equal(catalogueReadiness(realCtx).filter((r) => r.assignable).length, 0);
});
