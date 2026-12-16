import type { Express, RequestHandler, Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { pool } from "../../db";
import { authenticateToken, type AuthRequest } from "../../middleware/auth";
import { getCompanyScope, CompanyScopeError } from "../../middleware/company-scope";
import { withTenant } from "../../infrastructure/database/tenant-context";

// Native member read surface. Do not weaken businessHandler's owner/admin
// boundary; this endpoint accepts no caller-supplied staff or tenant identity.
const query = z.object({ offset: z.string().regex(/^(0|[1-9][0-9]{0,5})$/).transform(Number).refine(n => n <= 100000 && n % 100 === 0).optional() }).strict();
const canonicalStaffId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function registerAssignedVisitRoutes(app: Express, deps: { pool: Pool; authenticate: RequestHandler } = { pool, authenticate: authenticateToken as RequestHandler }): void {
  app.get("/api/desk/business/my-visits", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); }, deps.authenticate, async (req: AuthRequest, res: Response) => {
    const actor = req.userId;
    if (typeof actor !== "string" || !actor || req.user?.id !== actor) { res.status(401).json({ error: "Authentication required" }); return; }
    const parsed = query.safeParse(req.query);
    if (!parsed.success) { res.status(400).json({ error: "Invalid visit page request" }); return; }
    try {
      const company = getCompanyScope(req), offset = parsed.data.offset ?? 0;
      const data = await withTenant(deps.pool, company, async client => {
        const role = (await client.query<{ role: unknown }>("SELECT public.business_actor_role($1,$2) AS role", [company, actor])).rows[0]?.role;
        if (role !== "owner" && role !== "admin" && role !== "member") return null;
        // Non-UUID legacy accounts cannot hold canonical UUID assignments.
        if (!canonicalStaffId.test(actor)) return { companyId: company, actorId: actor, rows: [], offset, hasMore: false };
        const rows = (await client.query(
          `SELECT v.id,v.company_id AS "companyId",v.work_order_id AS "jobId",
          v.assigned_user_id AS "assignedUserId",j.title,v.status,j.status AS "jobStatus",
          v.scheduled_start AS "scheduledStart",v.scheduled_end AS "scheduledEnd",
          v.arrived_at AS "arrivedAt",v.completed_at AS "completedAt"
          FROM visits v JOIN work_orders j ON j.company_id=v.company_id AND j.id=v.work_order_id
          WHERE v.company_id=$1 AND v.assigned_user_id=$2::uuid
          ORDER BY CASE WHEN v.status IN ('scheduled','arrived','in_progress') THEN 0 ELSE 1 END,
          v.scheduled_start,v.id LIMIT 101 OFFSET $3`, [company, actor, offset])).rows;
        return { companyId: company, actorId: actor, rows: rows.slice(0,100), offset, hasMore: rows.length > 100 && offset < 100000 };
      }, { appRole: "desk_app" });
      if (!data) { res.status(403).json({ error: "Current company membership required" }); return; }
      res.json({ data });
    } catch (error) {
      if (error instanceof CompanyScopeError) { res.status(403).json({ error: "Company scope required" }); return; }
      res.status(500).json({ error: "Assigned visits unavailable" });
    }
  });
}
