import type { Express, RequestHandler } from "express";
import { authenticateToken, requireRole } from "../../middleware/auth";
import { requireCompanyScope } from "../../middleware/company-scope";
import { pool } from "../../db";
import type { TenantPool } from "../../infrastructure/database/tenant-context";
import { logAuditEvent } from "../../services/audit-log";
import { logger } from "../../utils/logger";
import { createPostgresScheduleStore } from "../../modules/marketing/workflows/follow-up-schedule-pg.ts";
import { createFollowUpScheduleRouter } from "../../modules/marketing/workflows/follow-up-schedule-routes.ts";

/**
 * Follow-up schedule admin API (#361). Admin only, company from the verified session, never public.
 * The pool is only handed to createPostgresScheduleStore, which runs every query inside withTenant() for the
 * signed-in company, so row-level security applies.
 */
export function registerFollowUpScheduleRoutes(app: Express): void {
  try {
    const store = createPostgresScheduleStore({ pool: pool as unknown as TenantPool });
    app.use(createFollowUpScheduleRouter(
      {
        store,
        audit: (entry) => logAuditEvent({
          action: "follow_up_schedule.changed",
          resourceType: "follow_up_schedule",
          resourceId: entry.kind,
          metadata: { companyId: entry.companyId, change: entry.change, actorId: entry.actorId },
        }),
      },
      {
        authenticate: authenticateToken as unknown as RequestHandler,
        requireAdmin: requireRole("admin") as unknown as RequestHandler,
        requireCompanyScope: requireCompanyScope(),
      },
    ));
  } catch (error) {
    logger.error(`[FollowUpSchedules] not mounted: ${error instanceof Error ? error.name : "error"}`);
  }
}
