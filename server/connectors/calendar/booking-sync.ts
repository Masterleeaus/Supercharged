/**
 * Keeps a company's connected work calendars in step with its bookings (#354).
 *
 * When a booking is confirmed, an event is held and then confirmed on each connected calendar (Google Calendar,
 * Outlook). When a booking is cancelled, that event is deleted. A move updates the event's times. Each step goes
 * through createBookingOps, so a replay shares one idempotency key and the vendor never sees a second write, and
 * the event id each calendar returned is kept in a link store so later steps act on the same event.
 *
 * Nothing here can fail or slow a booking: every call catches its own errors and reports them through onError
 * with a fixed code. The runner already writes one audit line per vendor call. Calendly is not a target: it is a
 * scheduling page that books into its own calendars, so the booking providers keep using it as they do today.
 */
import type { ConnectorCredentials, ConnectorDefinition } from '../sdk/contract.ts';
import { ConnectorError } from '../sdk/contract.ts';
import type { AuditSink } from '../sdk/audit.ts';
import { createBookingOps, type Slot } from './booking-ops.ts';

/** Calendars a booking is written to. Order is the order they are written in. */
export const SYNCED_CALENDAR_CONNECTORS = ['google-calendar', 'outlook-calendar'] as const;
export type SyncedCalendarConnector = (typeof SYNCED_CALENDAR_CONNECTORS)[number];

export type CalendarEventLinkStatus = 'held' | 'confirmed' | 'cancelled';

export interface CalendarEventLink {
  companyId: string;
  appointmentId: string;
  connectorId: string;
  eventId: string;
  status: CalendarEventLinkStatus;
  startsAt: string;
  endsAt: string;
}

export interface CalendarEventLinkStore {
  get(companyId: string, appointmentId: string, connectorId: string): Promise<CalendarEventLink | null>;
  /** Inserts or replaces the link for (company, appointment, connector). */
  put(link: CalendarEventLink): Promise<void>;
}

/** The parts of an appointment the calendars need. Customer contact details are not sent. */
export interface SyncedBooking {
  id: string;
  customerName: string;
  startsAt: Date;
  endsAt: Date;
  status: 'confirmed' | 'waitlisted' | 'cancelled';
}

export type BookingSyncErrorCode = 'not_connected' | 'vendor_failed' | 'store_failed';

export interface BookingCalendarSyncDeps {
  /** Calendar connectors this company has enabled and connected, for example ['google-calendar']. */
  connectedCalendars(companyId: string): Promise<string[]>;
  definitionFor(connectorId: string): ConnectorDefinition | undefined;
  credentialsFor(companyId: string, connectorId: string): Promise<ConnectorCredentials>;
  links: CalendarEventLinkStore;
  audit: AuditSink;
  onError?(companyId: string, connectorId: string, code: BookingSyncErrorCode): void;
  now?: () => Date;
}

export interface BookingCalendarSync {
  /** A booking was made or promoted to confirmed. Waitlisted and cancelled bookings write nothing. */
  booked(companyId: string, booking: SyncedBooking): Promise<void>;
  /** A booking was cancelled. Deletes each linked event that is not already cancelled. */
  cancelled(companyId: string, booking: SyncedBooking): Promise<void>;
  /** A booking moved to new times. Updates each linked event that is still live. */
  moved(companyId: string, booking: SyncedBooking): Promise<void>;
}

function slotOf(booking: SyncedBooking): Slot {
  return { startsAt: booking.startsAt.toISOString(), endsAt: booking.endsAt.toISOString(), timezone: 'UTC' };
}

/** The event title on the business's own calendar. Only the customer's name, never contact details. */
export function eventSummary(booking: SyncedBooking): string {
  const name = booking.customerName.trim().slice(0, 120);
  return name === '' ? 'Booking' : `Booking: ${name}`;
}

export function createBookingCalendarSync(deps: BookingCalendarSyncDeps): BookingCalendarSync {
  const report = (companyId: string, connectorId: string, err: unknown) => {
    const code: BookingSyncErrorCode =
      err instanceof ConnectorError && err.code === 'auth'
        ? 'not_connected'
        : err instanceof ConnectorError
          ? 'vendor_failed'
          : err instanceof SyncStoreError
            ? 'store_failed'
            : 'vendor_failed';
    try {
      deps.onError?.(companyId, connectorId, code);
    } catch {
      // A reporter that throws is ignored.
    }
  };

  const opsFor = async (companyId: string, connectorId: string) => {
    const definition = deps.definitionFor(connectorId);
    if (!definition) throw new ConnectorError('auth', 'connector is not registered');
    const credentials = await deps.credentialsFor(companyId, connectorId);
    return createBookingOps({ definition, companyId, credentials, audit: deps.audit, now: deps.now });
  };

  const save = async (link: CalendarEventLink) => {
    try {
      await deps.links.put(link);
    } catch {
      throw new SyncStoreError();
    }
  };

  const targets = async (companyId: string): Promise<string[]> => {
    try {
      const connected = await deps.connectedCalendars(companyId);
      return SYNCED_CALENDAR_CONNECTORS.filter((id) => connected.includes(id));
    } catch {
      return [];
    }
  };

  const eachCalendar = async (companyId: string, step: (connectorId: string) => Promise<void>) => {
    for (const connectorId of await targets(companyId)) {
      try {
        await step(connectorId);
      } catch (err) {
        report(companyId, connectorId, err);
      }
    }
  };

  return {
    async booked(companyId, booking) {
      if (booking.status !== 'confirmed') return;
      await eachCalendar(companyId, async (connectorId) => {
        const existing = await deps.links.get(companyId, booking.id, connectorId);
        if (existing && existing.status !== 'held') return;
        const ops = await opsFor(companyId, connectorId);
        const slot = slotOf(booking);
        const eventId = existing?.eventId ?? (await ops.hold(booking.id, slot, eventSummary(booking))).eventId;
        if (!existing) {
          await save({ companyId, appointmentId: booking.id, connectorId, eventId, status: 'held', startsAt: slot.startsAt, endsAt: slot.endsAt });
        }
        await ops.confirm(booking.id, eventId);
        await save({ companyId, appointmentId: booking.id, connectorId, eventId, status: 'confirmed', startsAt: slot.startsAt, endsAt: slot.endsAt });
      });
    },

    async cancelled(companyId, booking) {
      await eachCalendar(companyId, async (connectorId) => {
        const link = await deps.links.get(companyId, booking.id, connectorId);
        if (!link || link.status === 'cancelled') return;
        const ops = await opsFor(companyId, connectorId);
        await ops.cancel(booking.id, link.eventId);
        await save({ ...link, status: 'cancelled' });
      });
    },

    async moved(companyId, booking) {
      await eachCalendar(companyId, async (connectorId) => {
        const link = await deps.links.get(companyId, booking.id, connectorId);
        if (!link || link.status === 'cancelled') return;
        const slot = slotOf(booking);
        if (link.startsAt === slot.startsAt && link.endsAt === slot.endsAt) return;
        const ops = await opsFor(companyId, connectorId);
        await ops.reschedule(booking.id, link.eventId, slot);
        await save({ ...link, startsAt: slot.startsAt, endsAt: slot.endsAt });
      });
    },
  };
}

class SyncStoreError extends Error {
  constructor() {
    super('calendar link store failed');
    this.name = 'SyncStoreError';
  }
}

/** In-memory link store, for tests and for running without a database. */
export function createMemoryCalendarEventLinks(): CalendarEventLinkStore & { all(): CalendarEventLink[] } {
  const rows = new Map<string, CalendarEventLink>();
  const key = (companyId: string, appointmentId: string, connectorId: string) => `${companyId}\u0000${appointmentId}\u0000${connectorId}`;
  return {
    async get(companyId, appointmentId, connectorId) {
      const row = rows.get(key(companyId, appointmentId, connectorId));
      return row ? { ...row } : null;
    },
    async put(link) {
      rows.set(key(link.companyId, link.appointmentId, link.connectorId), { ...link });
    },
    all() {
      return [...rows.values()].map((r) => ({ ...r }));
    },
  };
}
