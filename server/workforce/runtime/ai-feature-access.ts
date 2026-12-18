/** All hosted AI features require paid admission (#1089). Local deterministic Smart Tasks and FAQ resolution do not invoke this gate. Legacy feature IDs remain recognized for compatibility; they no longer grant free inference. Company-bound tier and funding checks are separate required work. */
import type { PaidPlanEntitlement } from './paid-plan-entitlement.ts';

export const PAID_AI_FEATURES = ['assistant', 'agent_team', 'workforce_run'] as const;
export const FREE_AI_FEATURES = ['smart_task_step', 'smart_task_setup', 'front_desk_faq'] as const;

export type AiFeature = (typeof PAID_AI_FEATURES)[number] | (typeof FREE_AI_FEATURES)[number];

export interface AiFeatureAccess {
  allowed(companyId: string, feature: AiFeature): Promise<boolean>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAID = new Set<string>(PAID_AI_FEATURES);
const FREE = new Set<string>(FREE_AI_FEATURES);

export function aiFeatureNeedsPaidPlan(feature: string): boolean | null {
  if (PAID.has(feature)) return true;
  if (FREE.has(feature)) return true;
  return null;
}

export function createAiFeatureAccess(deps: { entitlement: PaidPlanEntitlement }): AiFeatureAccess {
  const { entitlement } = deps;
  return {
    async allowed(companyId, feature) {
      if (typeof companyId !== 'string' || !UUID.test(companyId)) return false;
      const needsPaid = aiFeatureNeedsPaidPlan(feature as string);
      if (needsPaid === null) return false;
      try {
        return (await entitlement.hasPaidPlan(companyId)) === true;
      } catch {
        return false;
      }
    },
  };
}
