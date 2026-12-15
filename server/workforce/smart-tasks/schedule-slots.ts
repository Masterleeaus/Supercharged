/**
 * Calendar-based Smart Task slots (#613). Pure planning for the existing
 * scheduler; no timers, queue or second schedule registry. A trusted caller
 * supplies the company zone, persisted local anchor and bounded UTC window.
 * Gaps are skipped, folds use the earlier instant exactly once. Retrying a
 * slot uses its original reference, never a new timestamp.
 */
import { isPlaceTimezone, resolveLocalTime } from '../../modules/chatbot/bookings/local-time.ts';
import { isValidTimezone, wallPartsOf } from '../../modules/chatbot/bookings/availability.ts';
import { parseAt, parseEvery } from './validate.ts';

const DAY = 86_400_000;
const MAX_WINDOW = 31 * DAY;
const MIN_DATE = Date.UTC(1970, 0, 1);
const MAX_DATE = Date.UTC(9999, 11, 31);
export interface WallClockSchedule {
  every: string;
  at: string;
  timezone: string;
  /** Persisted local calendar date from activation; do not reset on retry/restart. */
  anchorDate: string;
}
export interface WallClockSlot {
  localDate: string;
  dueAt: number;
  ref: string;
}
function dateKey(value: string): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new TypeError('Invalid schedule anchor date');
  const [y, m, d] = value.split('-').map(Number);
  const at = Date.UTC(y, m - 1, d);
  if (at < MIN_DATE || at > MAX_DATE || new Date(at).toISOString().slice(0, 10) !== value) throw new TypeError('Invalid schedule anchor date');
  return at;
}
function instant(value: number): number {
  if (!Number.isSafeInteger(value) || value < MIN_DATE || value >= MAX_DATE) throw new TypeError('Invalid schedule instant');
  return value;
}
function localDay(at: number, zone: string): number {
  const wall = wallPartsOf(new Date(at), zone);
  return Date.UTC(wall.year, wall.month - 1, wall.day);
}
function config(schedule: WallClockSchedule) {
  const minutes = parseEvery(schedule.every), at = parseAt(schedule.at);
  if (minutes === null || minutes < 1440 || minutes % 1440 !== 0 || at === null ||
      !isPlaceTimezone(schedule.timezone) || !isValidTimezone(schedule.timezone)) {
    throw new TypeError('Schedule requires whole days, local time and a valid IANA timezone');
  }
  return { anchor: dateKey(schedule.anchorDate), days: minutes / 1440, hour: Math.floor(at / 60), minute: at % 60, zone: schedule.timezone };
}
function resolveDay(day: number, c: ReturnType<typeof config>): WallClockSlot | null {
  const date = new Date(day);
  const resolved = resolveLocalTime(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), c.hour, c.minute, c.zone);
  if (resolved.kind === 'nonexistent') return null;
  const dueAt = (resolved.kind === 'ambiguous' ? resolved.earlier : resolved.instant).getTime();
  if (!Number.isSafeInteger(dueAt)) throw new Error('Invalid resolved schedule slot');
  return { localDate: date.toISOString().slice(0, 10), dueAt, ref: 'schedule:' + new Date(dueAt).toISOString() };
}
/**
 * Enumerate due slots in (after, through], at most 31 days. Persist the
 * watermark only after durable dispatch/recording; an outage beyond the
 * bounded window requires explicit reconciliation, never silent replay.
 */
export function dueWallClockSlots(schedule: WallClockSchedule, after: number, through: number): WallClockSlot[] {
  instant(after); instant(through);
  if (through < after || through - after > MAX_WINDOW) throw new RangeError('Invalid or oversized schedule window');
  const c = config(schedule);
  // Pad the local boundary for timezone changes and dateline transitions.
  const first = Math.max(c.anchor, localDay(after, c.zone) - 2 * DAY);
  const last = localDay(through, c.zone) + 2 * DAY;
  const stride = c.days * DAY;
  const result: WallClockSlot[] = [];
  for (let day = c.anchor + Math.ceil((first - c.anchor) / stride) * stride; day <= last; day += stride) {
    const slot = resolveDay(day, c);
    if (slot && slot.dueAt > after && slot.dueAt <= through) result.push(slot);
  }
  return result.sort((a, b) => a.dueAt - b.dueAt);
}
/** Next occurrence strictly after an instant; no fixed UTC 24-hour recurrence. */
export function nextWallClockSlot(schedule: WallClockSchedule, after: number): WallClockSlot {
  instant(after);
  const c = config(schedule);
  const stride = c.days * DAY;
  const first = Math.max(c.anchor, localDay(after, c.zone) - 2 * DAY);
  let day = c.anchor + Math.ceil((first - c.anchor) / stride) * stride;
  // A bounded guard avoids runaway computation even for malformed timezone data.
  for (let i = 0; i < 10 && day < MAX_DATE; i++, day += stride) {
    const slot = resolveDay(day, c);
    if (slot && slot.dueAt > after) return slot;
  }
  throw new RangeError('No next wall-clock slot in supported range');
}
