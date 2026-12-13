// Per-company follow-up schedule overrides (#361). Stores only schedules that pass parseSchedule.
// Missing company overrides fall back to DEFAULT_SCHEDULES. A rejected save changes nothing.
// The store is a port. createMemoryScheduleStore is for tests; follow-up-schedule-pg.ts is the
// PostgreSQL store behind the signed-in admin API in follow-up-schedule-routes.ts.

import {
  DEFAULT_SCHEDULES,
  FOLLOW_UP_KINDS,
  parseSchedule,
  type FollowUpKind,
  type FollowUpSchedule,
} from './follow-up-schedule.ts';

export interface ScheduleOverrideStore {
  get(companyId: string, kind: FollowUpKind): Promise<FollowUpSchedule | null>;
  put(companyId: string, schedule: FollowUpSchedule, actorId?: string | null): Promise<void>;
  /** Removes the company's edit for this kind, so the default applies again. */
  remove(companyId: string, kind: FollowUpKind): Promise<void>;
}

export type SaveScheduleResult =
  | { ok: true; schedule: FollowUpSchedule }
  | { ok: false; errors: string[] };

export function createMemoryScheduleStore(): ScheduleOverrideStore {
  const data = new Map<string, FollowUpSchedule>();
  const key = (companyId: string, kind: FollowUpKind) => `${companyId}:${kind}`;
  return {
    async get(companyId, kind) {
      const found = data.get(key(companyId, kind));
      return found ? structuredClone(found) : null;
    },
    async put(companyId, schedule) {
      data.set(key(companyId, schedule.kind), structuredClone(schedule));
    },
    async remove(companyId, kind) {
      data.delete(key(companyId, kind));
    },
  };
}

export async function saveScheduleOverride(
  store: ScheduleOverrideStore,
  companyId: string,
  kind: FollowUpKind,
  raw: unknown,
  actorId: string | null = null,
): Promise<SaveScheduleResult> {
  if (!companyId) return { ok: false, errors: ['companyId is required'] };
  const parsed = parseSchedule(kind, raw);
  if (!parsed.ok) return parsed;
  await store.put(companyId, parsed.schedule, actorId);
  return { ok: true, schedule: parsed.schedule };
}

export async function loadSchedules(
  store: ScheduleOverrideStore,
  companyId: string,
): Promise<Record<FollowUpKind, FollowUpSchedule>> {
  const out = structuredClone(DEFAULT_SCHEDULES);
  for (const kind of FOLLOW_UP_KINDS) {
    const override = await store.get(companyId, kind);
    if (override) out[kind] = override;
  }
  return out;
}
