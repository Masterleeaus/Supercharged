import type { Express, RequestHandler, Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { getCompanyScope } from "../../middleware/company-scope.ts";
import { withTenant, type TenantPool } from "../../infrastructure/database/tenant-context.ts";
import { ensureInitialCalendar } from "../../modules/chatbot/bookings/initial-calendar.ts";
import { ChatbotError } from "../../modules/chatbot/chatbot-scope.ts";

export function registerOnboardingCalendarRoutes(app: Express, deps: {pool: TenantPool; authenticate: RequestHandler}): void {
  app.post("/api/desk/business/onboarding/calendar", deps.authenticate, async (req: AuthRequest,res: Response) => {
    res.setHeader("Cache-Control","no-store");
    if (typeof req.userId !== "string" || !req.userId || req.user?.id !== req.userId) return res.status(401).json({error:"Authentication required"});
    let companyId: string;
    try { companyId = getCompanyScope(req); } catch { return res.status(403).json({error:"Company scope required"}); }
    try {
      const result = await withTenant(deps.pool,companyId,client=>ensureInitialCalendar(client,companyId,req.userId!,req.body));
      return res.json({data:result});
    } catch(error) {
      if (error instanceof ChatbotError && error.status === 403) return res.status(403).json({error:"Business administrator required"});
      if (error instanceof TypeError || error instanceof RangeError || error instanceof ChatbotError && error.status >= 400 && error.status < 500) return res.status(400).json({error:"Invalid calendar details"});
      return res.status(503).json({error:"Calendar setup unavailable. Retry to check your existing calendar."});
    }
  });
}
