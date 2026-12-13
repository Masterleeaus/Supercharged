/**
 * PostgreSQL store for per-company follow-up schedules (#361), over migration 0035.
 *
 * Every read and write runs through withTenant, so the session carries the company and the row-level policy
 * applies; the company id is also filtered on explicitly. A stored schedule is validated again when read, and
 * a row that no longer passes is ignored, so the default applies rather than an unexpected send time.
 */
import { withTenant, type TenantPool } from '../../../infrastructure/database/tenant-context.ts';
import { parseSchedule, type FollowUpKind, type FollowUpSchedule } from './follow-up-schedule.ts';
import type { ScheduleOverrideStore } from './follow-up-schedule-store.ts';

export function createPostgresScheduleStore(options: { pool: TenantPool }): ScheduleOverrideStore {
  const pool = options?.pool;
  if (!pool || typeof pool.connect !== 'function') throw new TypeError('pool_required');
  return {
    async get(companyId: string, kind: FollowUpKind): Promise<FollowUpSchedule | null> {
      return withTenant(pool, companyId, async (client) => {
        const result = await client.query<{ schedule: unknown }>(
          'SELECT schedule FROM follow_up_schedule_overrides WHERE company_id = $1 AND kind = $2',
          [companyId, kind],
        );
        const row = result.rows[0];
        if (!row) return null;
        const parsed = parseSchedule(kind, row.schedule);
        return parsed.ok ? parsed.schedule : null;
      });
    },
    async put(companyId: string, schedule: FollowUpSchedule, actorId: string | null = null): Promise<void> {
      await withTenant(pool, companyId, async (client) => {
        await client.query(
          `INSERT INTO follow_up_schedule_overrides (company_id, kind, schedule, updated_by, updated_at)
           VALUES ($1, $2, $3::jsonb, $4, now())
           ON CONFLICT (company_id, kind)
           DO UPDATE SET schedule = EXCLUDED.schedule, updated_by = EXCLUDED.updated_by, updated_at = now()`,
          [companyId, schedule.kind, JSON.stringify(schedule), actorId === null ? null : String(actorId).slice(0, 64)],
        );
      });
    },
    async remove(companyId: string, kind: FollowUpKind): Promise<void> {
      await withTenant(pool, companyId, async (client) => {
        await client.query('DELETE FROM follow_up_schedule_overrides WHERE company_id = $1 AND kind = $2', [companyId, kind]);
      });
    },
  };
}
