// Customer directory access uses current native company membership, not billing plans or JWT roles.
import type { Response, NextFunction } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { getCompanyScope, CompanyScopeError } from "../../middleware/company-scope.ts";
import { isCompanyRole } from "../company-invitations.ts";

export const CUSTOMER_MEMBERSHIP_SQL = `SELECT m.role
  FROM public.user_company_memberships m
  JOIN public.users u ON u.id = m.user_id
 WHERE m.user_id = $1 AND m.company_id = $2::uuid
   AND u.is_active IS TRUE AND u.is_deleted IS FALSE`;

interface MembershipQuery {
  query(text: string, values: string[]): Promise<{ rows: Array<{ role: unknown }> }>;
}

/** Recheck the account and membership for every request. No platform-role bypass. */
export function customerAccess(db: MembershipQuery, destructive = false, onError?: (error: unknown) => void) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    if (typeof req.userId !== "string" || !req.userId || req.user?.id !== req.userId) {
      return res.status(401).json({ error: "Authentication required" });
    }
    try {
      const companyId = getCompanyScope(req);
      const result = await db.query(CUSTOMER_MEMBERSHIP_SQL, [req.userId, companyId]);
      const role = result.rows.length === 1 ? result.rows[0].role : null;
      if (!isCompanyRole(role) || (destructive && role === "member")) {
        return res.status(403).json({ error: "Insufficient company permissions" });
      }
    } catch (error) {
      if (error instanceof CompanyScopeError) {
        return res.status(403).json({ error: "Company scope required" });
      }
      onError?.(error);
      return res.status(500).json({ error: "Failed to verify company access" });
    }
    next();
  };
}
