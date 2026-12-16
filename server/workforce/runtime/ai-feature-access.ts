/**
 * Which AI features each business may use (issue 710; owner decisions 16 December 2026).
 *
 * - Paid plan only: the heavier AI, the Assistant and the Agent Teams. Both run on the shared workforce runtime,
 *   so a call through that runtime (`workforce_run`) needs a paid plan too.
 * - Every business, free plans included: the low-token AI features the repository defines.
 *   - `smart_task_step`: a Smart Task's narrow AI step (classify, extract, summarise or draft), only when its
 *     deterministic checks could not decide, with a per-step token cap (MAX_AI_TOKENS in smart-tasks/validate.ts,
 *     #613 "Low-token architecture").
 *   - `smart_task_setup`: the AI free-text addition in the Smart Task outcome settings (#732).
 *   - `front_desk_faq`: Front Desk Free answers, which also stay under their own monthly meter
 *     (docs/FRONT_DESK_FREE_AI_BUDGET.md).
 *
 * A free feature still keeps its own token caps and budgets; this only says that no paid plan is needed. An
 * unknown feature, a bad business id or any error means no.
 */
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
  if (FREE.has(feature)) return false;
  return null;
}

export function createAiFeatureAccess(deps: { entitlement: PaidPlanEntitlement }): AiFeatureAccess {
  const { entitlement } = deps;
  return {
    async allowed(companyId, feature) {
      if (typeof companyId !== 'string' || !UUID.test(companyId)) return false;
      const needsPaid = aiFeatureNeedsPaidPlan(feature as string);
      if (needsPaid === null) return false;
      if (needsPaid === false) return true;
      try {
        return (await entitlement.hasPaidPlan(companyId)) === true;
      } catch {
        return false;
      }
    },
  };
}
