import type { Express, RequestHandler, Response } from 'express';
import type { Pool, PoolClient } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { AuthRequest } from '../../middleware/auth';
import { getCompanyScope, CompanyScopeError } from '../../middleware/company-scope.ts';
import { withTenant } from '../../infrastructure/database/tenant-context.ts';
import { bookingQueries } from '../../modules/chatbot/bookings/drizzle-booking-storage.ts';
import { ChatbotError } from '../../modules/chatbot/chatbot-scope.ts';
import { validateStaffUserId, validateStaffHoursInput, validateTimeOffInput, validateTimeOffId, validateRangeQuery, MAX_TIME_OFF_DAYS } from '../../modules/chatbot/bookings/validation.ts';

type BookingExecutor = Parameters<typeof bookingQueries.staffHoursRow>[0];
type ScopedOperation = (db: BookingExecutor, company: string, staff: string, req: AuthRequest) => Promise<unknown>;

function invalid(): never { throw new ChatbotError('Invalid staff settings request', 400); }
function plain(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return invalid();
  return value as Record<string, unknown>;
}
function noQuery(req: AuthRequest): void { if (Object.keys(req.query).length) invalid(); }
function emptyBody(req: AuthRequest): void {
  if (req.body !== undefined && Object.keys(plain(req.body)).length) invalid();
}
function version(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 2147483646) return invalid();
  return value;
}

function generation(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)) return invalid();
  return value;
}

/** Native owner settings. Reuse 0056's query builders on the actual pinned pg
 * client, not a new pool or a nested transaction that could commit the role lock.
 * The shared staff advisory lock also serializes leave with booking writes. */
export function registerStaffSettingsRoutes(app: Express, deps: { pool: Pool; authenticate: RequestHandler }): void {
  const prefix = '/api/desk/business/staff/:staffUserId';
  const scoped = (operation: ScopedOperation): RequestHandler => async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.userId;
    if (typeof actor !== 'string' || !actor || req.user?.id !== actor) { res.status(401).json({ error: 'Authentication required' }); return; }
    try {
      const company = getCompanyScope(req);
      const staff = validateStaffUserId(req.params.staffUserId);
      const data = await withTenant(deps.pool, company, async client => {
        const role = (await client.query<{ role: unknown }>('SELECT public.business_actor_role($1,$2) AS role', [company, actor])).rows[0]?.role;
        if (role !== 'owner' && role !== 'admin') throw new ChatbotError('Business administrator required', 403);
        const db = drizzle(client as PoolClient);
        const active = await bookingQueries.staffIsActive(db, company, staff);
        if (active.rows[0]?.active !== true) throw new ChatbotError('Staff not found', 404);
        return operation(db, company, staff, req);
      }, { appRole: 'desk_app' });
      res.json({ data });
    } catch (error) {
      if (error instanceof CompanyScopeError) { res.status(403).json({ error: 'Company scope required' }); return; }
      if (error instanceof ChatbotError && error.status >= 400 && error.status < 500) { res.status(error.status).json({ error: error.message }); return; }
      res.status(500).json({ error: 'Staff settings unavailable' });
    }
  };

  app.get(prefix + '/hours', deps.authenticate, scoped(async (db, co, staff, req) => {
    noQuery(req); emptyBody(req);
    return (await bookingQueries.staffHoursSettingsRow(db, co, staff))[0] ?? null;
  }));
  app.put(prefix + '/hours', deps.authenticate, scoped(async (db, co, staff, req) => {
    noQuery(req);
    const { expectedVersion, expectedGeneration, ...input } = plain(req.body);
    const expected = expectedVersion === null ? null : version(expectedVersion);
    const lifetime = expected === null && expectedGeneration === null ? null : generation(expectedGeneration);
    if ((expected === null) !== (lifetime === null)) invalid();
    const hours = validateStaffHoursInput(input);
    await bookingQueries.lockStaff(db, co, staff);
    const current = (await bookingQueries.staffHoursSettingsRow(db, co, staff, true))[0];
    if ((current?.version ?? null) !== expected || (current?.generation ?? null) !== lifetime) throw new ChatbotError('Staff hours changed, reload and try again', 409);
    if (expected === null) {
      const rows = await bookingQueries.insertStaffHoursIfAbsent(db, co, staff, hours, new Date());
      if (rows.length !== 1) throw new ChatbotError('Staff hours changed, reload and try again', 409);
      return rows[0];
    }
    const rows = await bookingQueries.updateStaffHoursAtVersion(db, co, staff, hours, expected, new Date());
    if (rows.length !== 1) throw new ChatbotError('Staff hours changed, reload and try again', 409);
    return { ...rows[0], generation: lifetime };
  }));
  app.delete(prefix + '/hours', deps.authenticate, scoped(async (db, co, staff, req) => {
    noQuery(req);
    const body = plain(req.body);
    if (Object.keys(body).length !== 2) invalid();
    const expected = version(body.expectedVersion);
    const lifetime = generation(body.expectedGeneration);
    await bookingQueries.lockStaff(db, co, staff);
    const current = (await bookingQueries.staffHoursSettingsRow(db, co, staff, true))[0];
    if (!current) return { removed: false };
    if (current.version !== expected || current.generation !== lifetime) throw new ChatbotError('Staff hours changed, reload and try again', 409);
    return { removed: (await bookingQueries.deleteStaffHours(db, co, staff)).length === 1 };
  }));
  app.get(prefix + '/time-off', deps.authenticate, scoped(async (db, co, staff, req) => {
    emptyBody(req);
    if (Object.keys(req.query).some(key => key !== 'from' && key !== 'to')) invalid();
    const { from, to } = validateRangeQuery(req.query, MAX_TIME_OFF_DAYS);
    return bookingQueries.timeOffInRange(db, co, staff, { from, to });
  }));
  app.post(prefix + '/time-off', deps.authenticate, scoped(async (db, co, staff, req) => {
    noQuery(req);
    const input = validateTimeOffInput(req.body);
    await bookingQueries.lockStaff(db, co, staff);
    const range = { from: input.startsAt, to: input.endsAt };
    const existing = (await bookingQueries.timeOffInRange(db, co, staff, range)).find(row =>
      row.startsAt.getTime() === input.startsAt.getTime() && row.endsAt.getTime() === input.endsAt.getTime() && (row.reason ?? null) === input.reason);
    const timeOff = existing ?? (await bookingQueries.insertTimeOff(db, co, { staffUserId: staff, ...input }, new Date()))[0];
    if (!timeOff) throw new Error('Time off insert unavailable');
    const bookings = await bookingQueries.staffAppointmentsInRange(db, co, staff, range);
    return { timeOff, created: !existing, overlappingBookings: bookings.map(row => ({ id: row.id, startsAt: row.startsAt, endsAt: row.endsAt, status: row.status })) };
  }));
  app.delete(prefix + '/time-off/:id', deps.authenticate, scoped(async (db, co, staff, req) => {
    noQuery(req); emptyBody(req);
    const id = validateTimeOffId(req.params.id);
    await bookingQueries.lockStaff(db, co, staff);
    return { removed: (await bookingQueries.deleteTimeOff(db, co, staff, id)).length === 1 };
  }));
}
