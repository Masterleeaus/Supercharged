/**
 * Follow-up schedule admin API (#361). Every route runs: authenticate, admin role, company scope, rate limiter.
 * The company comes only from the verified session (res.locals.companyId); bodies and params never choose it.
 *
 *   GET    /api/follow-up-schedules        the company's schedule for quotes, invoices and leads, and the defaults
 *   PUT    /api/follow-up-schedules/:kind  save an edited schedule for one kind (validated; every error listed)
 *   DELETE /api/follow-up-schedules/:kind  go back to the default for one kind
 *
 * A payment demand step still needs a person's approval every time it is sent; saving a schedule never
 * approves one.
 */
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { apiRateLimiter } from '../../../middleware/rateLimiter.ts';
import { DEFAULT_SCHEDULES, FOLLOW_UP_KINDS, type FollowUpKind } from './follow-up-schedule.ts';
import { loadSchedules, saveScheduleOverride, type ScheduleOverrideStore } from './follow-up-schedule-store.ts';

export const FOLLOW_UP_SCHEDULES_PATH = '/api/follow-up-schedules';

export interface FollowUpScheduleRouteGuards {
  authenticate: RequestHandler;
  requireAdmin: RequestHandler;
  requireCompanyScope: RequestHandler;
}

export interface FollowUpScheduleAudit {
  (entry: { companyId: string; actorId: string | null; kind: FollowUpKind; change: 'saved' | 'reset' }): Promise<void>;
}

function companyOf(res: Response): string | null {
  const companyId = res.locals?.companyId;
  return typeof companyId === 'string' && companyId.length > 0 ? companyId : null;
}

function actorOf(req: Request): string | null {
  const user = (req as Request & { user?: { id?: unknown; userId?: unknown } }).user;
  const id = user?.id ?? user?.userId;
  return typeof id === 'string' || typeof id === 'number' ? String(id) : null;
}

function kindOf(req: Request): FollowUpKind | null {
  const kind = req.params.kind;
  return typeof kind === 'string' && (FOLLOW_UP_KINDS as readonly string[]).includes(kind) ? (kind as FollowUpKind) : null;
}

export function createFollowUpScheduleRouter(
  deps: { store: ScheduleOverrideStore; audit?: FollowUpScheduleAudit },
  guards: FollowUpScheduleRouteGuards,
): Router {
  const router = Router();
  const chain = [guards.authenticate, guards.requireAdmin, guards.requireCompanyScope, apiRateLimiter];

  const wrap =
    (fn: (req: Request, res: Response) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction) => {
      fn(req, res).catch(() => {
        if (!res.headersSent) {
          res.status(503).json({ error: 'unavailable', message: 'Follow-up schedules could not be read or saved.', fix: 'Try again in a minute.' });
        } else {
          next();
        }
      });
    };

  const forbidden = (res: Response) =>
    res.status(403).json({ error: 'forbidden', message: 'No company is selected for this session.', fix: 'Sign in again.' });
  const badKind = (res: Response) =>
    res.status(404).json({ error: 'not_found', message: 'That follow-up kind does not exist.', fix: 'Use quote, invoice or lead.' });

  router.get(FOLLOW_UP_SCHEDULES_PATH, ...chain, wrap(async (_req, res) => {
    const companyId = companyOf(res);
    if (!companyId) return void forbidden(res);
    const schedules = await loadSchedules(deps.store, companyId);
    const edited: Record<string, boolean> = {};
    for (const kind of FOLLOW_UP_KINDS) edited[kind] = (await deps.store.get(companyId, kind)) !== null;
    res.json({ schedules, defaults: DEFAULT_SCHEDULES, edited });
  }));

  router.put(`${FOLLOW_UP_SCHEDULES_PATH}/:kind`, ...chain, wrap(async (req, res) => {
    const companyId = companyOf(res);
    if (!companyId) return void forbidden(res);
    const kind = kindOf(req);
    if (!kind) return void badKind(res);
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return void res.status(400).json({ error: 'validation', message: 'The schedule is missing.', fix: 'Send the schedule as an object.', errors: ['schedule must be an object'] });
    }
    // Only the schedule fields are read; anything else in the body, such as a company id, is ignored.
    const { steps, escalateAfterAttempts, expireAfterHours } = body as Record<string, unknown>;
    const actorId = actorOf(req);
    const result = await saveScheduleOverride(deps.store, companyId, kind, { steps, escalateAfterAttempts, expireAfterHours }, actorId);
    if (result.ok === false) {
      return void res.status(400).json({ error: 'validation', message: 'The schedule was not saved.', fix: 'Fix the items listed and save again.', errors: result.errors });
    }
    await deps.audit?.({ companyId, actorId, kind, change: 'saved' }).catch(() => undefined);
    res.json({ schedule: result.schedule, edited: true });
  }));

  router.delete(`${FOLLOW_UP_SCHEDULES_PATH}/:kind`, ...chain, wrap(async (req, res) => {
    const companyId = companyOf(res);
    if (!companyId) return void forbidden(res);
    const kind = kindOf(req);
    if (!kind) return void badKind(res);
    await deps.store.remove(companyId, kind);
    await deps.audit?.({ companyId, actorId: actorOf(req), kind, change: 'reset' }).catch(() => undefined);
    res.json({ schedule: DEFAULT_SCHEDULES[kind], edited: false });
  }));

  return router;
}
