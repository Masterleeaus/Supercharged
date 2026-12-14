/**
 * Trigger registry (#613): which active Smart Tasks a schedule tick, an event, a threshold reading or a webhook
 * starts. Kept per company, so one company's event can never start another company's task.
 * Pure: the caller owns the clock, the scheduler and storage.
 */
import { parseAt, parseEvery } from './validate.ts';
import type { SmartTask } from './types.ts';

export interface ScheduledTrigger {
  companyId: string;
  taskId: string;
  intervalMs: number;
  firstRunAt: number;
}

/**
 * The first run of a schedule. With `at` (whole days only) it is the next time the company's local clock shows that
 * time; `localOffsetMinutes` is the company's UTC offset at `nowMs`, so daylight saving is the caller's to supply.
 */
export function firstRunAt(nowMs: number, every: string, at: string | undefined, localOffsetMinutes: number): number {
  const minutes = parseEvery(every);
  if (minutes === null) throw new Error(`invalid schedule "${every}"`);
  if (at === undefined) return nowMs + minutes * 60_000;
  const atMinutes = parseAt(at);
  if (atMinutes === null) throw new Error(`invalid time "${at}"`);
  const localNow = nowMs + localOffsetMinutes * 60_000;
  const dayStart = Math.floor(localNow / 86_400_000) * 86_400_000;
  let localRun = dayStart + atMinutes * 60_000;
  if (localRun <= localNow) localRun += 86_400_000;
  return localRun - localOffsetMinutes * 60_000;
}

/** True when a threshold reading meets the task's threshold. A missing or non-numeric reading never does. */
export function thresholdMet(task: SmartTask, reading: unknown): boolean {
  if (task.trigger.type !== 'threshold' || typeof reading !== 'number' || !Number.isFinite(reading)) return false;
  const { op, value } = task.trigger;
  if (op === 'gt') return reading > value;
  if (op === 'gte') return reading >= value;
  if (op === 'lt') return reading < value;
  return reading <= value;
}

/**
 * The key a run is deduplicated on. The same task version and the same trigger reference give the same key,
 * so a replayed event or a scheduler retry cannot run the task twice.
 */
export function runKey(task: Pick<SmartTask, 'companyId' | 'id' | 'version'>, triggerKind: string, ref: string): string {
  return [task.companyId, task.id, task.version, triggerKind, ref].join('|');
}

export interface TriggerRegistry {
  /** Adds or replaces a task. Only active tasks are ever returned. */
  put(task: SmartTask): void;
  remove(companyId: string, taskId: string): void;
  get(companyId: string, taskId: string): SmartTask | undefined;
  forEvent(companyId: string, event: string): SmartTask[];
  forWebhook(companyId: string, hookId: string): SmartTask[];
  forMetric(companyId: string, metric: string): SmartTask[];
  scheduled(nowMs: number, localOffsetMinutes: (companyId: string) => number): ScheduledTrigger[];
}

export function createTriggerRegistry(): TriggerRegistry {
  const byCompany = new Map<string, Map<string, SmartTask>>();
  const active = (companyId: string): SmartTask[] =>
    [...(byCompany.get(companyId)?.values() ?? [])].filter((t) => t.state === 'active');

  return {
    put(task) {
      if (typeof task.companyId !== 'string' || task.companyId.length === 0) throw new Error('a Smart Task needs a companyId');
      let tasks = byCompany.get(task.companyId);
      if (!tasks) {
        tasks = new Map();
        byCompany.set(task.companyId, tasks);
      }
      tasks.set(task.id, task);
    },
    remove(companyId, taskId) {
      byCompany.get(companyId)?.delete(taskId);
    },
    get(companyId, taskId) {
      return byCompany.get(companyId)?.get(taskId);
    },
    forEvent(companyId, event) {
      return active(companyId).filter((t) => t.trigger.type === 'event' && t.trigger.event === event);
    },
    forWebhook(companyId, hookId) {
      return active(companyId).filter((t) => t.trigger.type === 'webhook' && t.trigger.hookId === hookId);
    },
    forMetric(companyId, metric) {
      return active(companyId).filter((t) => t.trigger.type === 'threshold' && t.trigger.metric === metric);
    },
    scheduled(nowMs, localOffsetMinutes) {
      const out: ScheduledTrigger[] = [];
      for (const companyId of byCompany.keys()) {
        for (const t of active(companyId)) {
          if (t.trigger.type !== 'schedule' && t.trigger.type !== 'threshold') continue;
          const at = t.trigger.type === 'schedule' ? t.trigger.at : undefined;
          out.push({
            companyId,
            taskId: t.id,
            intervalMs: (parseEvery(t.trigger.every) as number) * 60_000,
            firstRunAt: firstRunAt(nowMs, t.trigger.every, at, localOffsetMinutes(companyId)),
          });
        }
      }
      return out;
    },
  };
}
