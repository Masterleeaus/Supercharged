/**
 * The model draft configuration server start hands to the workforce runtime (issue 710).
 *
 * It joins three things, and returns nothing unless all three are in place:
 *   - the owner-approved price and spend caps from the server environment (model-policy-env.ts, strict, no defaults);
 *   - a provider key in WORKFORCE_OPENAI_API_KEY (checked present, never read into logs);
 *   - the paid-plan check (paid-plan-entitlement.ts, owner decision 16 December 2026) as the authorize step, asked
 *     on every model call, so only businesses on a paid plan can use AI and a lapsed plan stops at the next call.
 *
 * This builds configuration only. It makes no model call, and the runtime still needs a business-scoped run before
 * any call can happen.
 */
import { readModelPolicy, describeModelPolicyProblem, type ModelPolicyProblem } from './model-policy-env.ts';
import type { PaidPlanEntitlement } from './paid-plan-entitlement.ts';
import type { TenantModelDeps } from './tenant-model-provider.ts';

export type ModelDraftConfig = Omit<TenantModelDeps, 'companyId'> & { env: Record<string, string | undefined> };

export type ModelDraftProblem = ModelPolicyProblem | 'key_missing';

export type ModelDraftResult = { ok: true; draft: ModelDraftConfig } | { ok: false; problem: ModelDraftProblem };

export interface ModelDraftDeps {
  pool: TenantModelDeps['pool'];
  entitlement: PaidPlanEntitlement;
  redact: TenantModelDeps['redact'];
  fetch?: TenantModelDeps['fetch'];
  sleep?: TenantModelDeps['sleep'];
}

export function buildModelDraft(env: Record<string, string | undefined>, deps: ModelDraftDeps): ModelDraftResult {
  const policy = readModelPolicy(env);
  if (policy.ok === false) return { ok: false, problem: policy.problem };
  const key = env.WORKFORCE_OPENAI_API_KEY;
  if (typeof key !== 'string' || key.trim() === '') return { ok: false, problem: 'key_missing' };
  const { entitlement } = deps;
  const draft: ModelDraftConfig = {
    env,
    pool: deps.pool,
    policy: policy.policy,
    redact: deps.redact,
    ...(deps.fetch !== undefined ? { fetch: deps.fetch } : {}),
    ...(deps.sleep !== undefined ? { sleep: deps.sleep } : {}),
    // Paid plan only. Compose adds its own live run, scope and control checks around this.
    authorize: async (companyId: string) => {
      try {
        return (await entitlement.hasPaidPlan(companyId)) === true;
      } catch {
        return false;
      }
    },
  };
  return { ok: true, draft };
}

/** A safe line for logs: names what is missing, never echoes a value. */
export function describeModelDraftProblem(problem: ModelDraftProblem): string {
  if (problem === 'key_missing') return 'AI provider key is missing (WORKFORCE_OPENAI_API_KEY)';
  return describeModelPolicyProblem(problem);
}
