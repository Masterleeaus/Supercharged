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
 * A per-company daily cap (plan.limits.maxRunsPerDay) stops a busy pack from using a company's whole budget.
 */
import type { CreateRunInput, RunResult } from '../runtime/run.ts';
import type { JobSpec } from '../runtime/scheduler.ts';
import { createTeam, type RoleSource, type Team } from '../runtime/team.ts';
import type { AssignmentPlan, PlannedDuty } from './assign.ts';
import type { PackContext } from './types.ts';
import { parseAt, parseEvery } from './validate.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export interface QueuedDuty {
  companyId: string;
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
  onQueued?: (item: QueuedDuty) => void | Promise<void>;
}

export interface ProactiveTeam {
  /** Jobs to hand to scheduler.schedule(). One per schedule duty. */
  jobs: JobSpec[];
  /** Runs the event duties for one bridge event. Unknown events and events no duty listens for do nothing. */
  dispatchEvent(event: string, eventRef?: string): Promise<DutyOutcome[]>;
  /** Runs one duty now, by id. For a manual "run now" button and for tests. */
  runDuty(dutyId: string): Promise<DutyOutcome>;
  /** Runs queued today for this company and pack. */
  runsToday(): number;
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
 * Builds the proactive side of an assigned Team. Throws on a plan that is not a Team (an Assistant has no duties)
 * or a role the catalogue no longer has, so a broken pack fails at start-up rather than at 3 am.
 */
export function createProactiveTeam(plan: AssignmentPlan, deps: ProactiveDeps): ProactiveTeam {
  if (plan.mode !== 'team') throw new TypeError('only an Agent Team has proactive duties');

  // One single-member team per duty role, built once so each run gets the same snapshot.
  const teams = new Map<string, Team>();
  for (const duty of plan.duties) {
    if (teams.has(duty.roleId)) continue;
    teams.set(
      duty.roleId,
      createTeam({ id: `${plan.teamId}--${duty.roleId}`, name: `${plan.packId} ${duty.roleId}`, members: [{ roleId: duty.roleId, coordinator: true }] }, deps.roles),
    );
  }

  let dayKey = -1;
  let count = 0;
  const offsetOf = () => deps.localOffsetMinutes?.(plan.companyId) ?? 0;
  const today = () => Math.floor((deps.now() + offsetOf() * MINUTE_MS) / DAY_MS);

  async function queue(duty: PlannedDuty, trigger: string, eventRef?: string): Promise<DutyOutcome> {
    const key = today();
    if (key !== dayKey) {
      dayKey = key;
      count = 0;
    }
    if (count >= plan.limits.maxRunsPerDay) return { status: 'skipped', reason: 'daily_cap' };
    count += 1;
    const result = await deps.engine.createRun({
      companyId: plan.companyId,
      team: teams.get(duty.roleId) as Team,
      budget: { ...plan.limits.runBudget },
    });
    if (result.ok !== true) return { status: 'refused', reason: String((result as { reason?: unknown }).reason) };
    await deps.onQueued?.({
      companyId: plan.companyId,
      packId: plan.packId,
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
    const minutes = parseEvery(duty.trigger.every) as number;
    jobs.push({
      id: `${plan.teamId}:${duty.dutyId}`,
      companyId: plan.companyId,
      agentId: duty.agentId,
      runAt: firstRunAt(deps.now(), duty.trigger.every, duty.trigger.at, offsetOf()),
      kind: 'recurring',
      intervalMs: minutes * MINUTE_MS,
      workKind: 'scheduled',
      work: async () => {
        const outcome = await queue(duty, 'schedule');
        // A refusal is thrown so the scheduler records the attempt and retries with backoff. A daily cap is not a failure.
        if (outcome.status === 'refused') throw new Error(`duty ${duty.dutyId} refused: ${outcome.reason}`);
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
    async runDuty(dutyId) {
      const duty = plan.duties.find((d) => d.dutyId === dutyId);
      if (!duty) return { status: 'refused', reason: 'duty_unknown' };
      return queue(duty, duty.trigger.type === 'event' ? duty.trigger.event : 'schedule');
    },
    runsToday() {
      return dayKey === today() ? count : 0;
    },
  };
}
