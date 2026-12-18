/**
 * Register one bounded overdue-review sweep with the existing workforce
 * scheduler. Only company registry IDs are read across companies; task,
 * cursor and effect operations remain in the native tenant runner.
 * No auto-activation, new timers, model calls or customer sends.
 */
import type { JobSpec } from '../runtime/scheduler.ts';
import type { SqlExecutor } from '../runtime/pg-store.ts';
import type { CalendarRecoveryResult } from './calendar-recovery.ts';
import { tickTenantOverdueSchedule } from './tenant-overdue-schedule.ts';
import type { TenantOverdueRunnerDeps } from './tenant-overdue-runner.ts';
import { OVERDUE_REVIEW_SPEC, type ReviewTaskSpec } from './review-task-spec.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const OVERDUE_SWEEP_JOB_ID = OVERDUE_REVIEW_SPEC.sweepJobId;
export const OVERDUE_SWEEP_OWNER = 'workforce-system';
export const OVERDUE_SWEEP_INTERVAL_MS = 15 * 60_000;
export const OVERDUE_SWEEP_PAGE_SIZE = 64;

export interface OverdueSweepReport {
  status: 'complete' | 'disabled' | 'source_failed' | 'busy';
  visited: number;
  inactive: number;
  current: number;
  advanced: number;
  blocked: number;
  changed: number;
  failed: number;
}
export interface OverdueSweepOptions {
  schedule(spec: JobSpec): void;
  now(): number;
  /** Explicit live operator switch. Missing or false must not dispatch. */
  enabled(): boolean;
  /** Trusted keyset page of company registry IDs, never customer input. */
  page(after: string | null, limit: number): Promise<readonly string[]>;
  tick(companyId: string): Promise<CalendarRecoveryResult>;
  /** Aggregate counts only; no tenant IDs or dependency error messages. */
  report(result: OverdueSweepReport): void;
  /** Scheduler job id; defaults to the overdue sweep. */
  jobId?: string;
}
function validId(id: unknown): id is string {
  return typeof id === 'string' && UUID.test(id);
}
function isEnabled(check: () => boolean): boolean {
  try { return check() === true; } catch { return false; }
}
function pageIsValid(ids: readonly string[], after: string | null): boolean {
  if (!Array.isArray(ids) || ids.length > OVERDUE_SWEEP_PAGE_SIZE) return false;
  let previous = after;
  for (const id of ids) {
    if (!validId(id) || (previous !== null && id <= previous)) return false;
    previous = id;
  }
  return true;
}
/** Uses the canonical company registry through a server-owned system reader. */
export function createOverdueCompanyPage(db: SqlExecutor) {
  return async (after: string | null, limit: number): Promise<readonly string[]> => {
    if ((after !== null && !validId(after)) || !Number.isInteger(limit) || limit < 1 ||
        limit > OVERDUE_SWEEP_PAGE_SIZE) throw Error('overdue_sweep_page_invalid');
    const result = await db.query(
      'SELECT id::text AS company_id FROM public.companies WHERE ($1::uuid IS NULL OR id>$1::uuid) ORDER BY id LIMIT $2',
      [after,limit]);
    const ids = result.rows.map(row=>row.company_id);
    if (ids.length > limit || !ids.every(validId) || !pageIsValid(ids,after)) throw Error('overdue_sweep_page_invalid');
    return ids;
  };
}

/** One existing scheduler job, one page per occurrence. Durable task cursors
 * and claims make restarting the page walk at the beginning safe. */
export function scheduleOverdueSweep(options: OverdueSweepOptions) {
  if (!options || typeof options.schedule !== 'function' || typeof options.enabled !== 'function' ||
      typeof options.now !== 'function' || typeof options.page !== 'function' ||
      typeof options.tick !== 'function' || typeof options.report !== 'function') throw Error('overdue_sweep_dependencies_required');
  const start = options.now();
  if (!Number.isSafeInteger(start) || start < 0) throw Error('overdue_sweep_clock_invalid');
  let after: string | null = null;
  let busy = false;
  function report(status: OverdueSweepReport['status']): OverdueSweepReport {
    return {status,visited:0,inactive:0,current:0,advanced:0,blocked:0,changed:0,failed:0};
  }
  async function runPage(result: OverdueSweepReport): Promise<OverdueSweepReport> {
    if (!isEnabled(options.enabled)) {result.status='disabled';return result;}
    let ids: readonly string[];
    try {
      ids = await options.page(after,OVERDUE_SWEEP_PAGE_SIZE);
      if (!pageIsValid(ids,after)) throw Error('overdue_sweep_page_invalid');
    } catch {
      result.status='source_failed';
      return result;
    }
    for (const id of ids) {
      if (!isEnabled(options.enabled)) {result.status='disabled';return result;}
      result.visited++;
      try {
        const outcome = await options.tick(id);
        switch(outcome.status) {
          case 'inactive': case 'current': case 'advanced': case 'blocked': case 'changed':
            result[outcome.status]++;
            break;
          default: result.failed++;
        }
      } catch {
        // Isolate each company; the next cycle can revisit this company's
        // durable cursor. Do not retry an uncertain domain effect here.
        result.failed++;
      }
      after=id;
    }
    if (ids.length < OVERDUE_SWEEP_PAGE_SIZE) after=null;
    return result;
  }
  async function runNow(): Promise<OverdueSweepReport> {
    if (busy) return report('busy');
    busy = true;
    const result = report('complete');
    try {
      await runPage(result);
    } finally {
      busy = false;
    }
    // Report outside finally so a reporter failure cannot mask an execution error.
    try { options.report({...result}); } catch { throw Error('overdue_sweep_report_failed'); }
    return result;
  }
  options.schedule({
    id:options.jobId ?? OVERDUE_SWEEP_JOB_ID,companyId:OVERDUE_SWEEP_OWNER,agentId:'smart-tasks',
    kind:'recurring',intervalMs:OVERDUE_SWEEP_INTERVAL_MS,runAt:start,workKind:'scheduled',
    work:async()=>{await runNow();},
  });
  return {runNow};
}

/** Native composition. Startup supplies the trusted company reader, rollout
 * switch, current entitlement policy and reporter; it never activates tasks. */
export function scheduleTenantOverdueSweep(options: {
  schedule(spec: JobSpec): void;
  companyDb: SqlExecutor;
  deps: TenantOverdueRunnerDeps;
  enabled(): boolean;
  report(result: OverdueSweepReport): void;
  spec?: ReviewTaskSpec;
}) {
  const spec = options?.spec ?? OVERDUE_REVIEW_SPEC;
  if (!options || !options.deps || typeof options.deps.authorize !== 'function' || typeof options.enabled !== 'function') throw Error('overdue_sweep_policy_required');
  const deps: TenantOverdueRunnerDeps = {
    ...options.deps,
    authorize: async input => isEnabled(options.enabled) && await options.deps.authorize(input) === true,
  };
  return scheduleOverdueSweep({
    schedule:options.schedule,now:deps.now,enabled:options.enabled,
    page:createOverdueCompanyPage(options.companyDb),
    tick:companyId=>tickTenantOverdueSchedule(companyId,deps,spec),
    report:options.report,jobId:spec.sweepJobId,
  });
}
