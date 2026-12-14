# Booking calendar sync (#354)

Supercharged writes its own bookings to the work calendars a company has connected, so the team sees them where they already plan their day.

## What happens

| In Supercharged | In each connected calendar |
| --- | --- |
| A booking is made (confirmed) | An event is held, then confirmed |
| A waitlisted booking is promoted | Same as a new booking |
| A booking is waitlisted | Nothing |
| A booking is cancelled | The event is deleted |
| A booking moves to a new time | The event's times are updated (the app has no move step yet) |

Calendars written to: Google Calendar (`google-calendar`) and Outlook (`outlook-calendar`). A calendar is used only when the company has enabled it, connected it and not paused it on the Connectors screen. Calendly is not written to: it is a booking page that books into its own calendars.

## Safety

- Every write goes through the connector runner with a stable idempotency key per booking and step, so a retry never makes a second event. The event id each calendar returns is kept in `booking_calendar_events` (migration 0038, row-level security by company).
- The event title is `Booking: <customer name>`. Email and phone are never sent.
- Calendar sync never fails or slows a booking. A failure is logged as `Booking calendar sync failed` with the connector and a fixed code (`not_connected`, `vendor_failed`, `store_failed`), and the runner writes one audit line per vendor call.

## Code

- `server/connectors/calendar/booking-sync.ts`: the sync and the in-memory link store.
- `server/connectors/calendar/booking-sync-pg.ts`: the PostgreSQL link store.
- `server/connectors/calendar/booking-sync-wiring.ts`: picks the company's connected calendars.
- `server/connectors/calendar/booking-sync-hook.ts`: what the booking service calls.
- Tests: `tests/connectors/booking-calendar-sync.test.mjs`, `tests/postgres/suppression-postgres-calendar-sync.test.mjs`.
