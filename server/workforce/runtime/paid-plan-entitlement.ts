/**
 * Which businesses may use AI (issue 710). Owner decision, 16 December 2026: paid plan only.
 *
 * A business has a paid plan when one of its owners (user_company_memberships role 'owner', an active account that
 * is not deleted) holds a subscription that is:
 *   - status 'active' and not past current_period_end;
 *   - on a plan that is active, is not named 'free', and has a monthly or yearly price above zero.
 *
 * Subscriptions must explicitly belong to the requested company as well as its owner. Null company bindings are denied. It fails
 * closed: a missing plan row, an unreadable price, a database error or a malformed company id all mean no AI.
 * The older user check (membership-service hasActiveMembership) treats a missing plan as paid; this one does not,
 * because here the answer lets the AI spend money.
 *
 * Read only. It changes nothing and is asked again on every model call (the model draft's authorize), so a plan
 * that lapses or is cancelled stops the AI at the next call.
 */

export interface EntitlementQuery {
  query(text: string, values: readonly unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface PaidPlanEntitlement {
  /** True only when the business currently has a paid plan. Never throws. */
  hasPaidPlan(companyId: string): Promise<boolean>;
}

const COMPANY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PAID_PLAN_SQL = `SELECT EXISTS (
  SELECT 1
    FROM public.user_company_memberships m
    JOIN public.users u ON u.id = m.user_id AND u.is_active = true AND u.is_deleted = false
    JOIN public.user_subscriptions s ON s.user_id = m.user_id AND s.company_id = m.company_id
    JOIN public.plans p ON p.id = s.plan_id
   WHERE m.company_id = $1::uuid
     AND m.role = 'owner'
     AND s.status = 'active'
     AND s.current_period_end > $2
     AND p.is_active = true
     AND lower(p.name) <> 'free'
     AND (p.monthly_price > 0 OR COALESCE(p.yearly_price, 0) > 0)
) AS paid`;

export function createPaidPlanEntitlement(deps: { db: EntitlementQuery; now?: () => Date }): PaidPlanEntitlement {
  const now = deps.now ?? (() => new Date());
  return {
    async hasPaidPlan(companyId: string): Promise<boolean> {
      if (typeof companyId !== 'string' || !COMPANY_ID.test(companyId)) return false;
      try {
        const at = now();
        if (!(at instanceof Date) || Number.isNaN(at.getTime())) return false;
        const result = await deps.db.query(PAID_PLAN_SQL, [companyId, at]);
        return result.rows.length === 1 && result.rows[0].paid === true;
      } catch {
        return false;
      }
    },
  };
}
