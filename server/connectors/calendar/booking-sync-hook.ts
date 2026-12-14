/**
 * The booking service's way into calendar sync (#354). Booking code calls notifyBookingCalendars after a booking
 * is confirmed, cancelled or moved; the connector wiring installs the sync once connectors are set up. Fire and
 * forget: calendar sync can never fail or slow the booking that raised it, and nothing is sent until a sync is
 * installed.
 */
import type { BookingCalendarSync, SyncedBooking } from './booking-sync.ts';

export type BookingCalendarChange = 'booked' | 'cancelled' | 'moved';

let installed: BookingCalendarSync | null = null;

export function setBookingCalendarSync(next: BookingCalendarSync | null): void {
  installed = next;
}

/** Never throws and never waits. A no-op until calendar sync is wired. */
export function notifyBookingCalendars(change: BookingCalendarChange, companyId: string, booking: SyncedBooking): void {
  const current = installed;
  if (!current) return;
  try {
    void current[change](companyId, booking).catch(() => undefined);
  } catch {
    // A sync that throws synchronously is ignored the same way.
  }
}
