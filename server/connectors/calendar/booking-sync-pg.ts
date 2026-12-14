/**
 * PostgreSQL link store for booking calendar sync (#354), over booking_calendar_events (migration 0038).
 *
 * Every read and write runs through withTenant, so the row-level policy applies, and the company id is also
 * filtered on explicitly. A row holds only the calendar's event id, the sync status and the times written.
 */
import { withTenant, type TenantPool } from '../../infrastructure/database/tenant-context.ts';
import type { CalendarEventLink, CalendarEventLinkStatus, CalendarEventLinkStore } from './booking-sync.ts';

const iso = (value: Date | string): string => (value instanceof Date ? value : new Date(value)).toISOString();

export function createPostgresCalendarEventLinks(options: { pool: TenantPool }): CalendarEventLinkStore {
  const pool = options?.pool;
  if (!pool || typeof pool.connect !== 'function') throw new TypeError('pool_required');

  return {
    async get(companyId, appointmentId, connectorId) {
      return withTenant(pool, companyId, async (client) => {
        const result = await client.query<{
          event_id: string;
          status: CalendarEventLinkStatus;
          starts_at: Date | string;
          ends_at: Date | string;
        }>(
          `SELECT event_id, status, starts_at, ends_at FROM booking_calendar_events
            WHERE company_id = $1 AND appointment_id = $2 AND connector_id = $3`,
          [companyId, appointmentId, connectorId],
        );
        const row = result.rows[0];
        if (!row) return null;
        const link: CalendarEventLink = {
          companyId,
          appointmentId,
          connectorId,
          eventId: row.event_id,
          status: row.status,
          startsAt: iso(row.starts_at),
          endsAt: iso(row.ends_at),
        };
        return link;
      });
    },

    async put(link) {
      await withTenant(pool, link.companyId, async (client) => {
        await client.query(
          `INSERT INTO booking_calendar_events (company_id, appointment_id, connector_id, event_id, status, starts_at, ends_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (company_id, appointment_id, connector_id)
           DO UPDATE SET event_id = EXCLUDED.event_id, status = EXCLUDED.status, starts_at = EXCLUDED.starts_at,
                         ends_at = EXCLUDED.ends_at, updated_at = now()`,
          [link.companyId, link.appointmentId, link.connectorId, link.eventId, link.status, link.startsAt, link.endsAt],
        );
      });
    },
  };
}
