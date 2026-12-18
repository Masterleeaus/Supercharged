/**
 * Proactive duties: what makes an Agent Team act without being asked.
 *
 * Each duty becomes either a recurring job on the workforce scheduler (runtime/scheduler.ts) or a listener for a
 * bridge event (connectors/bridge/events.ts). When it fires, it queues one run on the run engine (runtime/run.ts)
 * for a one-member team led by the duty's role, so the run carries that role's tools, risk tiers and autonomy and
 * nothing more. The duty's task text goes to the onQueued sink with the run id, for the composition root to hand
 * to the model step and to show on the task board.
 *
 * Runs are queued, never started here. Starting a run, calling tools and asking for approval stay with the run
 * engine and the approval ladder, so a duty cannot skip an owner approval.
 *
 * Each team has a per-company daily cap (plan.limits), so a busy team cannot use a company's whole budget.
 * Job ids are "<roster team>:<pack>:<duty>", stable across connections, so the same duty is never scheduled twice.
 *
 * buildAssignedTeams builds the runtime teams for work that starts with a team lead (a person's request or a goal).
 * The lead may delegate to every specialist the packs place on its team, on top of its own handoffTo list.
 */
import type { CreateRunInput, RunResult } from '../runtime/run.ts';
import type { JobSpec } from '../runtime/scheduler.ts';
import { createTeam, type RoleSource, type Team } from '../runtime/team.ts';
import type { AssignmentPlan, PlannedDuty } from './assign.ts';
import type { PackContext, TeamId } from './types.ts';
import { parseAt, parseEvery } from './validate.ts';
import { isKnownTimeZone, nextOccurrence } from '../runtime/local-schedule.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export interface QueuedDuty {
  companyId: string;
  connectionId: string;
  teamId: TeamId;
  packId: string;
  dutyId: string;
  roleId: string;
  agentId: string;
  task: string;
  tools: readonly string[];
  /** "schedule" or the bridge event name. */
  trigger: string;
  runId: string;
  /** For an event duty: the reference the caller passed with the event (an id, never the event body). */
  eventRef?: string;
}

export type DutyOutcome =
  | { status: 'queued'; runId: string }
  | { status: 'skipped'; reason: 'daily_cap' }
  | { status: 'refused'; reason: string };

export interface ProactiveDeps {
  engine: { createRun(input: CreateRunInput): Promise<RunResult> };
  roles: RoleSource;
  now: () => number;
  /** Company's offset from UTC in minutes (e.g. 660 for Melbourne in summer). Defaults to 0. */
  localOffsetMinutes?: (companyId: string) => number;
  /** Trusted business IANA zone. When supplied, invalid/missing values refuse runner construction. */
  timeZoneForCompany?: (companyId: string) => string | undefined;
  onQueued?: (item: QueuedDuty) => void | Promise<void>;
}

export interface ProactiveRunner {
  /** Jobs to hand to scheduler.schedule(). One per schedule duty. */
  jobs: JobSpec[];
  /** Runs the event duties for one bridge event. Unknown events and events no duty listens for do nothing. */
  dispatchEvent(event: string, eventRef?: string): Promise<DutyOutcome[]>;
  /** Runs one duty now, by its key ("<packId>:<dutyId>"). For a manual "run now" button and for tests. */
  runDuty(key: string): Promise<DutyOutcome>;
  /** Runs queued today for this company by one team. */
  runsToday(teamId: TeamId): number;
}

/** Adapts a PackContext to the RoleSource that createTeam reads. */
export function roleSourceFrom(context: Pick<PackContext, 'getRole'>): RoleSource {
  return {
    getRole(roleId) {
      const role = context.getRole(roleId);
      if (!role) return undefined;
      return {
        id: role.id,
        handoffTo: [...(role.handoffTo ?? [])],
        toolRisk: role.toolRisk,
        autonomy: role.autonomy,
        tools: [...role.tools],
        toolAccess: role.toolAccess,
      };
    },
  };
}

/**
 * A RoleSource where each team lead may also delegate to the given members. The members come from the packs
 * (assign.ts), so adding a pack adds work the lead can hand out without editing the lead's role file.
 */
export function teamRoleSource(base: RoleSource, leads: ReadonlyMap<string, readonly string[]>): RoleSource {
  return {
    getRole(roleId) {
      const role = base.getRole(roleId);
      const members = leads.get(roleId);
      if (!role || !members) return role;
      const handoffTo = [...role.handoffTo];
      for (const id of members) if (id !== roleId && !handoffTo.includes(id)) handoffTo.push(id);
      return { ...role, handoffTo };
    },
  };
}

/** The runtime teams of an assignment, with each lead able to delegate to its specialists. */
export function buildAssignedTeams(plan: AssignmentPlan, roles: RoleSource): Team[] {
  return plan.teams.map((input) => {
    const lead = input.members.find((m) => m.coordinator === true)?.roleId ?? '';
    const members = input.members.filter((m) => m.coordinator !== true).map((m) => m.roleId);
    return createTeam(input, teamRoleSource(roles, new Map([[lead, members]])));
  });
}

/** First time a schedule fires: the next local "at" time, or one interval from now. */
export function firstRunAt(nowMs: number, every: string, at: string | undefined, offsetMinutes = 0): number {
  const minutes = parseEvery(every);
  if (minutes === null) throw new TypeError(`invalid every: ${every}`);
  const atMinutes = at === undefined ? null : parseAt(at);
  if (atMinutes === null) return nowMs + minutes * MINUTE_MS;
  const offsetMs = offsetMinutes * MINUTE_MS;
  const localNow = nowMs + offsetMs;
  const localMidnight = Math.floor(localNow / DAY_MS) * DAY_MS;
  let candidate = localMidnight + atMinutes * MINUTE_MS;
  if (candidate <= localNow) candidate += DAY_MS;
  return candidate - offsetMs;
}

/**
 * Builds the proactive side of an assignment. Throws on an Assistant-only plan (an Assistant has no duties) or a
 * role the catalogue no longer has, so a broken pack fails at start-up rather than at 3 am.
 */
export function createProactiveRunner(plan: AssignmentPlan, deps: ProactiveDeps): ProactiveRunner {
  if (plan.mode !== 'team') throw new TypeError('only Agent Teams have proactive duties');

  // One single-member team per duty agent, built once so each run gets the same snapshot.
  const teams = new Map<string, Team>();
  for (const duty of plan.duties) {
    if (teams.has(duty.agentId)) continue;
    teams.set(
      duty.agentId,
      createTeam({ id: `${duty.agentId}--duty`, name: `${duty.teamId} ${duty.roleId}`, members: [{ roleId: duty.roleId, coordinator: true }] }, deps.roles),
    );
  }

  const timeZone = deps.timeZoneForCompany?.(plan.companyId);
  if (deps.timeZoneForCompany && !isKnownTimeZone(timeZone)) throw new TypeError('invalid company time zone');
  const calendarDay = timeZone ? new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }) : null;
  const counters = new Map<TeamId, { day: string | number; count: number }>();
  const offsetOf = () => deps.localOffsetMinutes?.(plan.companyId) ?? 0;
  const today = () => calendarDay ? calendarDay.format(new Date(deps.now())) : Math.floor((deps.now() + offsetOf() * MINUTE_MS) / DAY_MS);

  async function queue(duty: PlannedDuty, trigger: string, eventRef?: string): Promise<DutyOutcome> {
    const limits = plan.limits[duty.teamId];
    if (!limits) return { status: 'refused', reason: 'team_not_assigned' };
    const day = today();
    const counter = counters.get(duty.teamId);
    const current = counter && counter.day === day ? counter : { day, count: 0 };
    counters.set(duty.teamId, current);
    if (current.count >= limits.maxRunsPerDay) return { status: 'skipped', reason: 'daily_cap' };
    current.count += 1;
    const result = await deps.engine.createRun({
      companyId: plan.companyId,
      team: teams.get(duty.agentId) as Team,
      budget: { ...limits.runBudget },
    });
    if (result.ok !== true) return { status: 'refused', reason: String((result as { reason?: unknown }).reason) };
    await deps.onQueued?.({
      companyId: plan.companyId,
      connectionId: plan.connectionId,
      teamId: duty.teamId,
      packId: duty.packId,
      dutyId: duty.dutyId,
      roleId: duty.roleId,
      agentId: duty.agentId,
      task: duty.task,
      tools: duty.tools,
      trigger,
      runId: result.run.id,
      ...(eventRef === undefined ? {} : { eventRef }),
    });
    return { status: 'queued', runId: result.run.id };
  }

  const jobs: JobSpec[] = [];
  for (const duty of plan.duties) {
    if (duty.trigger.type !== 'schedule') continue;
    const minutes = parseEvery(duty.trigger.every);
    if (minutes === null) throw new TypeError(`invalid every: ${duty.trigger.every}`);
    let initial = firstRunAt(deps.now(), duty.trigger.every, duty.trigger.at, offsetOf());
    let recurrence: Pick<JobSpec, 'intervalMs' | 'nextSlotAt'> = { intervalMs: minutes * MINUTE_MS };
    if (timeZone && duty.trigger.at !== undefined) {
      const time = duty.trigger.at;
      const days = minutes / (24 * 60);
      if (!Number.isInteger(days) || days < 1 || days > 31 || parseAt(time) === null) throw new TypeError('invalid local recurrence');
      const nextDaily = (after: number) => nextOccurrence({ frequency: 'daily', time }, after, timeZone);
      const first = nextDaily(deps.now());
      if (first === null) throw new TypeError('no local occurrence');
      initial = first;
      recurrence = { nextSlotAt: (slot) => {
        let next: number | null = slot;
        for (let day = 0; day < days && next !== null; day++) next = nextDaily(next);
        return next;
      } };
    }
    jobs.push({
      id: `team-${duty.teamId}:${duty.key}`,
      companyId: plan.companyId,
      agentId: duty.agentId,
      runAt: initial,
      kind: 'recurring',
      ...recurrence,
      workKind: 'scheduled',
      work: async () => {
        const outcome = await queue(duty, 'schedule');
        // A refusal is thrown so the scheduler records the attempt and retries with backoff. A daily cap is not a failure.
        if (outcome.status === 'refused') throw new Error(`duty ${duty.key} refused: ${outcome.reason}`);
        return outcome;
      },
    });
  }

  return {
    jobs,
    async dispatchEvent(event, eventRef) {
      const outcomes: DutyOutcome[] = [];
      for (const duty of plan.duties) {
        if (duty.trigger.type === 'event' && duty.trigger.event === event) outcomes.push(await queue(duty, event, eventRef));
      }
      return outcomes;
    },
    async runDuty(key) {
      const duty = plan.duties.find((d) => d.key === key);
      if (!duty) return { status: 'refused', reason: 'duty_unknown' };
      return queue(duty, duty.trigger.type === 'event' ? duty.trigger.event : 'schedule');
    },
    runsToday(teamId) {
      const counter = counters.get(teamId);
      return counter && counter.day === today() ? counter.count : 0;
    },
  };
}
