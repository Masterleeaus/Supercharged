/**
 * Operations booking reads on the canonical Supercharged records (issue 489).
 *
 * booking_requests.list and booking_requests.get read public.chatbot_appointments, the booking authority that the
 * booking service and the booking-to-quote handoff use (chatbot_booking_requests is only its repeat-request ledger).
 * Date and time are shown in the booking calendar's own timezone, and the service name comes from the linked
 * business service. Every read runs inside withTenant: one transaction on the restricted desk_app role with
 * app.company_id set, so row-level security pins the company. Each query also names the company and checks the
 * pinned setting, and every returned row is checked again.
 *
 * Read-only. No contact email or phone is selected. Type-only imports apart from withTenant.
 */
import { withTenant, type TenantPool, type TenantQueryClient } from '../../infrastructure/database/tenant-context.ts';
import type { CompanyId } from '../../services/ai-runtime/types.ts';
import type { BookingQuery, BookingRow, ReadStore } from './read-handlers.ts';

/** Canonical booking states (migration 0052). */
export const CANONICAL_BOOKING_STATUSES = ['confirmed', 'waitlisted', 'cancelled'] as const;
const BOOKING_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME = /^\d{2}:\d{2}$/;
const MAX_LIMIT = 51;

export class CanonicalBookingReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CanonicalBookingReadError';
  }
}

interface BookingDbRow {
  tenant: string;
  company_id: string;
  id: string;
  customer_name: string;
  local_date: string;
  local_time: string;
  duration_minutes: number;
  service_name: string | null;
  status: string;
}

const limitOf = (limit: number): number => {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw new CanonicalBookingReadError('Invalid read limit');
  return limit;
};

function bookingRow(companyId: string, row: BookingDbRow): BookingRow {
  if (row.tenant !== companyId || row.company_id !== companyId) throw new CanonicalBookingReadError('Canonical read scope mismatch');
  if (!(CANONICAL_BOOKING_STATUSES as readonly string[]).includes(row.status)) throw new CanonicalBookingReadError('Unknown booking status');
  if (!LOCAL_DATE.test(row.local_date) || !LOCAL_TIME.test(row.local_time)) throw new CanonicalBookingReadError('Invalid booking time');
  if (!Number.isSafeInteger(row.duration_minutes) || row.duration_minutes < 1) throw new CanonicalBookingReadError('Invalid booking length');
  return {
    companyId: companyId as CompanyId,
    id: row.id,
    contactName: row.customer_name,
    appointmentDate: row.local_date,
    appointmentTime: row.local_time,
    duration: row.duration_minutes,
    serviceName: row.service_name,
    status: row.status,
  };
}

const LOCAL_START = '(a.starts_at AT TIME ZONE cal.timezone)';
const BOOKING_COLUMNS = `current_setting('app.company_id',true) AS tenant, a.company_id::text AS company_id, a.id::text AS id,
  a.customer_name, to_char(${LOCAL_START},'YYYY-MM-DD') AS local_date, to_char(${LOCAL_START},'HH24:MI') AS local_time,
  round(extract(epoch FROM a.ends_at-a.starts_at)/60)::int AS duration_minutes, s.name AS service_name, a.status`;
const BOOKING_FROM = `FROM public.chatbot_appointments a
  JOIN public.chatbot_booking_calendars cal ON cal.company_id=a.company_id AND cal.id=a.calendar_id
  LEFT JOIN public.business_services s ON s.company_id=a.company_id AND s.id=a.service_id
 WHERE a.company_id=$1::uuid AND a.company_id=nullif(current_setting('app.company_id',true),'')::uuid`;

export async function listCanonicalBookings(db: Pick<TenantQueryClient, 'query'>, companyId: string, query: BookingQuery): Promise<BookingRow[]> {
  const limit = limitOf(query.limit);
  const values: unknown[] = [companyId];
  let filter = '';
  if (query.status !== undefined) {
    if (!(CANONICAL_BOOKING_STATUSES as readonly string[]).includes(query.status)) {
      throw new CanonicalBookingReadError('Invalid booking status: use confirmed, waitlisted or cancelled');
    }
    values.push(query.status);
    filter += ` AND a.status=$${values.length}`;
  }
  // Dates are the calendar's local dates, the way the business reads its own diary.
  for (const [value, op] of [[query.fromDate, '>='], [query.toDate, '<=']] as const) {
    if (value === undefined) continue;
    if (!LOCAL_DATE.test(value)) throw new CanonicalBookingReadError('Invalid booking date');
    values.push(value);
    filter += ` AND ${LOCAL_START}::date ${op} $${values.length}::date`;
  }
  values.push(limit);
  const result = await db.query<BookingDbRow>(
    `SELECT ${BOOKING_COLUMNS} ${BOOKING_FROM}${filter} ORDER BY a.starts_at, a.id LIMIT $${values.length}`,
    values,
  );
  return result.rows.map((row) => bookingRow(companyId, row));
}

export async function getCanonicalBooking(db: Pick<TenantQueryClient, 'query'>, companyId: string, id: string): Promise<BookingRow | null> {
  if (!BOOKING_ID.test(id)) return null;
  const result = await db.query<BookingDbRow>(`SELECT ${BOOKING_COLUMNS} ${BOOKING_FROM} AND a.id=$2`, [companyId, id]);
  if (result.rows.length > 1) throw new CanonicalBookingReadError('Canonical read returned more than one booking');
  return result.rows.length === 1 ? bookingRow(companyId, result.rows[0]) : null;
}

export interface CanonicalBookingReadOptions {
  pool: TenantPool;
  /** Restricted role for the tenant transaction. Defaults to withTenant's own default. */
  appRole?: string;
}

/** Booking reads for a ReadStore, tenant-pinned per call. */
export function createCanonicalBookingReads(options: CanonicalBookingReadOptions): Pick<ReadStore, 'listBookings' | 'getBooking'> {
  const { pool } = options;
  if (!pool || typeof pool.connect !== 'function') throw new Error('canonical booking reads need a pool');
  const tenantOptions = options.appRole === undefined ? {} : { appRole: options.appRole };
  const scoped = <T>(companyId: string, fn: (db: TenantQueryClient) => Promise<T>): Promise<T> =>
    withTenant(pool, companyId, fn, tenantOptions);
  return {
    listBookings: (companyId, query) => scoped(companyId, (db) => listCanonicalBookings(db, companyId, query)),
    getBooking: (companyId, id) => scoped(companyId, (db) => getCanonicalBooking(db, companyId, id)),
  };
}
