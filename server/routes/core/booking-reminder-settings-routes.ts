import type { Express, RequestHandler, Response } from 'express';
import type { AuthRequest } from '../../middleware/auth';
import { getCompanyScope, CompanyScopeError } from '../../middleware/company-scope.ts';
import {
  createBookingReminderSettings,
  BookingReminderSettingsError,
  type BookingReminderSettingsDeps,
} from '../../workforce/smart-tasks/booking-reminder-settings.ts';

export const BOOKING_REMINDER_SETTINGS_PATH = '/api/desk/business/smart-tasks/booking-reminder';

/** #613: owner/admin switch for booking reminders. The read and the change both check the caller's role in the database. */
export function registerBookingReminderSettingsRoutes(app: Express, deps: BookingReminderSettingsDeps & { authenticate: RequestHandler }): void {
  const handle = (write: boolean): RequestHandler => async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.userId;
    if (typeof actor !== 'string' || !actor || req.user?.id !== actor) { res.status(401).json({ error: 'Authentication required' }); return; }
    try {
      const companyId = getCompanyScope(req);
      if (Object.keys(req.query).length || (!write && req.body !== undefined && (req.body === null || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length))) {
        res.status(400).json({ error: 'invalid_change' }); return;
      }
      const settings = createBookingReminderSettings({ companyId, actorUserId: actor }, deps);
      res.json({ data: write ? await settings.change(req.body) : await settings.get() });
    } catch (error) {
      if (error instanceof CompanyScopeError) { res.status(403).json({ error: 'Company scope required' }); return; }
      if (error instanceof BookingReminderSettingsError) {
        res.status(error.code === 'forbidden' ? 403 : error.code === 'conflict' ? 409 : 400).json({ error: error.code }); return;
      }
      res.status(503).json({ error: 'Booking reminder settings unavailable' });
    }
  };
  app.get('/api/desk/business/smart-tasks/booking-reminder', deps.authenticate, handle(false));
  app.put('/api/desk/business/smart-tasks/booking-reminder', deps.authenticate, handle(true));
}
