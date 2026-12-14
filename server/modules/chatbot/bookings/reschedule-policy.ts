/**
 * Reschedule rules (#630). The bookings slice had no reschedule (DECISIONS.md D7).
 *
 * Behaviour taken from Scheduled's booking sidecar (BookingRescheduleFuturePolicy,
 * BookingRescheduleOverlapPolicy, BookingRescheduleState; Masterleeaus/Scheduled d0e1539, MIT, Titan
 * Zero). Rewritten here; no donor code is copied.
 *
 *   - Only a confirmed booking can move. Waitlisted entries are promoted, not moved; cancelled is final.
 *   - The new start must be in the future and at most 366 days ahead.
 *   - The new slot is checked against other bookings only: a booking never conflicts with itself.
 */
import { intervalsConflict } from "./availability.ts";
import { ChatbotError } from "../chatbot-scope.ts";
import type { AppointmentStatus, Interval } from "./types.ts";
import { BookingValidationError } from "./validation.ts";

const DAY_MS = 86_400_000;
export const MAX_RESCHEDULE_DAYS_AHEAD = 366;
export const RESCHEDULABLE_STATUSES: readonly AppointmentStatus[] = ["confirmed"];

export interface RescheduleCheck {
  status: AppointmentStatus;
  newStart: Date;
  newEnd: Date;
  now: Date;
}

export function assertReschedulable({ status, newStart, newEnd, now }: RescheduleCheck): void {
  if (!RESCHEDULABLE_STATUSES.includes(status)) {
    throw new ChatbotError(`A ${status} booking cannot be rescheduled`, 409);
  }
  const issues: string[] = [];
  if (!(newStart instanceof Date) || Number.isNaN(newStart.getTime())) issues.push("new start is not a valid time");
  if (!(newEnd instanceof Date) || Number.isNaN(newEnd.getTime())) issues.push("new end is not a valid time");
  if (issues.length) throw new BookingValidationError(issues);
  if (newEnd.getTime() <= newStart.getTime()) issues.push("new end must be after new start");
  if (newStart.getTime() <= now.getTime()) issues.push("new start must be in the future");
  if (newStart.getTime() > now.getTime() + MAX_RESCHEDULE_DAYS_AHEAD * DAY_MS) {
    issues.push(`new start must be within ${MAX_RESCHEDULE_DAYS_AHEAD} days`);
  }
  if (issues.length) throw new BookingValidationError(issues);
}

/** True when [start, end) conflicts with any other booking, ignoring the booking being moved. */
export function conflictsWithOthers(
  bookingId: string,
  target: Interval,
  others: ReadonlyArray<Interval & { id: string }>,
  bufferMs = 0,
): boolean {
  return others.some(
    (o) => o.id !== bookingId && intervalsConflict(o.start, o.end, target.start, target.end, bufferMs),
  );
}
