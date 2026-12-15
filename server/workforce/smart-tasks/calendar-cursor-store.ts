/**
 * Persisted activation-specific calendar cursor. Caller supplies trusted tenant
 * transaction and verified activation/owner policy; this is not a public API.
 * A pause, replacement or resume changes the head revision and invalidates
 * the old cursor. Never reset an existing activation's watermark.
 */
import type { SqlExecutor } from '../runtime/pg-store.ts';
import { nextWallClockSlot, type WallClockSchedule } from './schedule-slots.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const MAX_MS = Date.UTC(9999, 11, 31);
export interface CalendarCursor {
  companyId: string;
  taskId: string;
  version: string;
  headRevision: number;
  revision: number;
  watermark: number;
  schedule: WallClockSchedule;
}
function identity(companyId: string, taskId: string): void {
  if (typeof companyId !== 'string' || !UUID.test(companyId) ||
      typeof taskId !== 'string' || taskId.length > 60 || !ID.test(taskId)) throw new TypeError('Invalid calendar identity');
}
function rev(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 2147483647;
}
function millis(value: unknown): number {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0 || n >= MAX_MS) throw new TypeError('Invalid calendar watermark');
  return n;
}
const SELECT = `SELECT c.company_id,c.task_id,c.task_version,c.head_revision,c.revision,
 c.watermark_ms::text AS watermark_ms,c.timezone,c.anchor_date::text AS anchor_date,
 v.definition->'trigger'->>'every' AS every,v.definition->'trigger'->>'at' AS at
 FROM public.smart_task_calendar_cursors c
 JOIN public.smart_task_heads h ON h.company_id=c.company_id AND h.task_id=c.task_id
  AND h.revision=c.head_revision AND h.current_version=c.task_version AND h.state='active'
 JOIN public.smart_task_definitions v ON v.company_id=c.company_id AND v.task_id=c.task_id AND v.version=c.task_version
 WHERE c.company_id=$1 AND c.task_id=$2 AND v.definition->'trigger'->>'type'='schedule'`;
function decode(rows: Record<string, unknown>[], companyId: string, taskId: string): CalendarCursor | null {
  if (rows.length > 1) throw new Error('Duplicate active calendar cursor');
  const row = rows[0];
  if (!row) return null;
  if (row.company_id !== companyId || row.task_id !== taskId || typeof row.task_version !== 'string' ||
      !VERSION.test(row.task_version) || !rev(row.head_revision) || !rev(row.revision) ||
      typeof row.timezone !== 'string' || typeof row.anchor_date !== 'string' ||
      typeof row.every !== 'string' || typeof row.at !== 'string') throw new Error('Invalid persisted calendar cursor');
  const watermark = millis(row.watermark_ms);
  const schedule = {timezone:row.timezone,anchorDate:row.anchor_date,every:row.every,at:row.at};
  nextWallClockSlot(schedule,watermark);
  return {companyId,taskId,version:row.task_version,headRevision:row.head_revision,revision:row.revision,watermark,schedule};
}
export function createCalendarCursorStore(db: SqlExecutor) {
  async function current(companyId: string, taskId: string): Promise<CalendarCursor | null> {
    identity(companyId,taskId);
    return decode((await db.query(SELECT,[companyId,taskId])).rows,companyId,taskId);
  }
  return {
    current,
    /** Explicit activation registration, idempotent for the same revision and zone. */
    async initialize(companyId: string, taskId: string, expectedHeadRevision: number, timezone: string): Promise<CalendarCursor | null> {
      identity(companyId,taskId);
      if (!rev(expectedHeadRevision) || typeof timezone !== 'string') throw new TypeError('Invalid calendar activation');
      // Validate the zone before touching SQL. The actual anchor comes from the
      // active head's database timestamp, not a scheduler or client clock.
      nextWallClockSlot({every:'1d',at:'09:00',timezone,anchorDate:'2026-01-01'},Date.UTC(2026,0,1));
      const result = await db.query(`INSERT INTO public.smart_task_calendar_cursors
        (company_id,task_id,task_version,head_revision,timezone,anchor_date,watermark_ms)
        SELECT h.company_id,h.task_id,h.current_version,h.revision,$4,
          (h.updated_at AT TIME ZONE $4)::date,floor(extract(epoch FROM h.updated_at)*1000)::bigint
        FROM public.smart_task_heads h JOIN public.smart_task_definitions v
          ON v.company_id=h.company_id AND v.task_id=h.task_id AND v.version=h.current_version
        WHERE h.company_id=$1 AND h.task_id=$2 AND h.revision=$3 AND h.state='active'
          AND v.definition->'trigger'->>'type'='schedule' AND v.definition->'trigger'->>'at' IS NOT NULL
        ON CONFLICT(company_id,task_id,head_revision) DO NOTHING RETURNING head_revision`,
        [companyId,taskId,expectedHeadRevision,timezone]);
      if (result.rows.length > 1) throw new Error('Duplicate calendar activation');
      const cursor = await current(companyId,taskId);
      if (!cursor || cursor.headRevision !== expectedHeadRevision) return null;
      if (cursor.schedule.timezone !== timezone) throw new Error('Calendar activation timezone already pinned');
      return cursor;
    },
    /** Compare-and-set only for the still-current active head. Caller records terminal slots first. */
    async advance(expected: CalendarCursor, through: number): Promise<CalendarCursor | null> {
      identity(expected.companyId,expected.taskId);
      millis(expected.watermark); millis(through);
      if (!rev(expected.headRevision) || !rev(expected.revision) || through <= expected.watermark ||
          through - expected.watermark > 31*86400000) throw new TypeError('Invalid calendar advance');
      const result = await db.query(`UPDATE public.smart_task_calendar_cursors c
        SET watermark_ms=$7,revision=c.revision+1
        FROM public.smart_task_heads h
        WHERE c.company_id=$1 AND c.task_id=$2 AND c.head_revision=$3 AND c.task_version=$4
          AND c.revision=$5 AND c.watermark_ms=$6 AND h.company_id=c.company_id AND h.task_id=c.task_id
          AND h.revision=c.head_revision AND h.current_version=c.task_version AND h.state='active'
          AND $7<=floor(extract(epoch FROM clock_timestamp())*1000)::bigint
        RETURNING c.revision`,
        [expected.companyId,expected.taskId,expected.headRevision,expected.version,expected.revision,expected.watermark,through]);
      if (result.rows.length !== 1) return null;
      const cursor = await current(expected.companyId,expected.taskId);
      if (!cursor || cursor.headRevision !== expected.headRevision || cursor.revision !== expected.revision+1 ||
          cursor.watermark !== through) return null;
      return cursor;
    },
  };
}
