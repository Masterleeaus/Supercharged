/**
 * Local-time schedules for proactive duties: "every weekday at 09:00 in the business's own time zone".
 *
 * Ported from Workforce-Source/port/teams/workforce-runtime-v0.97.0 (ProactiveResponsibilityService::nextOccurrence),
 * rewritten in TypeScript. What it fixes: a duty that repeats every 24 hours from a fixed UTC offset drifts by an hour
 * at each daylight saving change (Melbourne is UTC+11 in summer and UTC+10 in winter). Here every occurrence is worked
 * out again on the business's wall clock, so 09:00 stays 09:00 all year.
 *
 * Differences from the donor, on purpose:
 * - An unknown time zone is refused (null), not swapped for the server's zone, so a bad setting never fires at the
 *   wrong hour.
 * - Input is validated strictly (parseLocalSchedule); the donor clamped bad values silently.
 * - Pure functions over epoch milliseconds. No clock, no database, no scheduler. The caller (the workforce scheduler)
 *   asks for the next occurrence after each run.
 *
 * Wiring this into server/workforce/capabilities/proactive.ts and the scheduler is left to the Agent Teams work (#489).
 */
import { wallPartsOf, zonedWallTimeToInstant } from '../../modules/chatbot/bookings/availability.ts';

export const LOCAL_FREQUENCIES = ['hourly', 'daily', 'weekdays', 'weekly', 'monthly'] as const;
export type LocalFrequency = (typeof LOCAL_FREQUENCIES)[number];

export interface LocalSchedule {
  frequency: LocalFrequency;
  /** Local "HH:MM", 24-hour. Not used by hourly. */
  time: string;
  /** ISO weekdays, 1 = Monday to 7 = Sunday. Only for weekly; at least one. */
  days?: readonly number[];
  /** Day of the month, 1 to 28 (every month has it). Only for monthly. */
  day?: number;
}

export type ParsedSchedule = { ok: true; schedule: LocalSchedule } | { ok: false; reason: string };

const TIME = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;
const DAY_MS = 86_400_000;
const MAX_DAYS_AHEAD = 370;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** True when the runtime knows this IANA time zone. */
export function isKnownTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== 'string' || timeZone.trim() === '' || timeZone.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Strict reader for a schedule from a pack or a setting. Unknown fields and fields that do not fit are refused. */
export function parseLocalSchedule(input: unknown): ParsedSchedule {
  if (!isPlainObject(input)) return { ok: false, reason: 'schedule must be an object' };
  for (const key of Object.keys(input)) {
    if (!['frequency', 'time', 'days', 'day'].includes(key)) return { ok: false, reason: `unknown field "${key}"` };
  }
  const frequency = input.frequency;
  if (typeof frequency !== 'string' || !(LOCAL_FREQUENCIES as readonly string[]).includes(frequency)) {
    return { ok: false, reason: `frequency must be one of ${LOCAL_FREQUENCIES.join(', ')}` };
  }
  const time = input.time === undefined && frequency === 'hourly' ? '00:00' : input.time;
  if (typeof time !== 'string' || !TIME.test(time)) return { ok: false, reason: 'time must be "HH:MM" (24-hour)' };

  const schedule: LocalSchedule = { frequency: frequency as LocalFrequency, time };
  if (frequency === 'weekly') {
    const days = input.days;
    if (!Array.isArray(days) || days.length === 0 || days.length > 7) return { ok: false, reason: 'weekly needs days, 1 (Monday) to 7 (Sunday)' };
    if (!days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)) return { ok: false, reason: 'days must be whole numbers from 1 to 7' };
    if (new Set(days).size !== days.length) return { ok: false, reason: 'days must not repeat' };
    schedule.days = [...days].sort((a, b) => a - b);
  } else if (input.days !== undefined) {
    return { ok: false, reason: 'days is only for weekly' };
  }
  if (frequency === 'monthly') {
    const day = input.day;
    if (!Number.isInteger(day) || (day as number) < 1 || (day as number) > 28) return { ok: false, reason: 'monthly needs day, 1 to 28' };
    schedule.day = day as number;
  } else if (input.day !== undefined) {
    return { ok: false, reason: 'day is only for monthly' };
  }
  return { ok: true, schedule };
}

function hourMinute(time: string): [number, number] {
  const match = TIME.exec(time) as RegExpExecArray;
  return [Number(match[1]), Number(match[2])];
}

/** ISO weekday (1 = Monday) of a calendar date. */
function isoWeekday(year: number, month: number, day: number): number {
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return utcDay === 0 ? 7 : utcDay;
}

/** The calendar date `offset` days after (year, month, day). */
function addDays(year: number, month: number, day: number, offset: number): { year: number; month: number; day: number } {
  const date = new Date(Date.UTC(year, month - 1, day) + offset * DAY_MS);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/**
 * The first occurrence strictly after `afterMs`, as epoch milliseconds, on the wall clock of `timeZone`.
 * Returns null for an unknown time zone or an invalid schedule, so the caller schedules nothing.
 * A local time that does not exist on a daylight saving start day resolves to the neighbouring instant.
 */
export function nextOccurrence(schedule: LocalSchedule, afterMs: number, timeZone: string): number | null {
  if (!Number.isFinite(afterMs) || !isKnownTimeZone(timeZone)) return null;
  const checked = parseLocalSchedule({ ...schedule });
  if (checked.ok === false) return null;
  const s = checked.schedule;
  const local = wallPartsOf(new Date(afterMs), timeZone);

  if (s.frequency === 'hourly') {
    // Top of the next local hour. Zones with half-hour offsets keep their own hour boundaries.
    for (let step = 1; step <= 3; step += 1) {
      const hours = local.hour + step;
      const target = addDays(local.year, local.month, local.day, Math.floor(hours / 24));
      const at = zonedWallTimeToInstant(target.year, target.month, target.day, hours % 24, 0, timeZone).getTime();
      if (at > afterMs) return at;
    }
    return null;
  }

  const [hour, minute] = hourMinute(s.time);

  if (s.frequency === 'monthly') {
    const day = s.day as number;
    for (let monthStep = 0; monthStep <= 2; monthStep += 1) {
      const monthIndex = local.month - 1 + monthStep;
      const year = local.year + Math.floor(monthIndex / 12);
      const month = (monthIndex % 12) + 1;
      const at = zonedWallTimeToInstant(year, month, day, hour, minute, timeZone).getTime();
      if (at > afterMs) return at;
    }
    return null;
  }

  const allowed = s.frequency === 'weekdays' ? [1, 2, 3, 4, 5] : s.frequency === 'weekly' ? (s.days as number[]) : null;
  for (let offset = 0; offset <= MAX_DAYS_AHEAD; offset += 1) {
    const date = addDays(local.year, local.month, local.day, offset);
    if (allowed && !allowed.includes(isoWeekday(date.year, date.month, date.day))) continue;
    const at = zonedWallTimeToInstant(date.year, date.month, date.day, hour, minute, timeZone).getTime();
    if (at > afterMs) return at;
  }
  return null;
}
