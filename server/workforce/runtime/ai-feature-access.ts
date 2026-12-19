/** Hosted AI feature admission (#710/#1089). All inference requires a paid plan; local deterministic Smart Tasks/FAQ never call this gate. This is a preliminary paid check, not the tier/funding/aggregate-budget authority. Unknown features and errors fail closed. */
import type { PaidPlanEntitlement } from './paid-plan-entitlement.ts';

export const PAID_AI_FEATURES = ['assistant', 'agent_team', 'workforce_run', 'smart_task_step', 'smart_task_setup', 'front_desk_faq'] as const;
// Compatibility export: no hosted AI features are included in Free.
export const FREE_AI_FEATURES = [] as const;

export type AiFeature = (typeof PAID_AI_FEATURES)[number] | (typeof FREE_AI_FEATURES)[number];

export interface AiFeatureAccess {
  allowed(companyId: string, feature: AiFeature): Promise<boolean>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAID = new Set<string>(PAID_AI_FEATURES);

export function aiFeatureNeedsPaidPlan(feature: string): boolean | null {
  if (PAID.has(feature)) return true;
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
