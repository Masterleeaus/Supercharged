/**
 * The model draft configuration server start hands to the workforce runtime (issue 710).
 *
 * It joins three things, and returns nothing unless all three are in place:
 *   - the owner-approved price and spend caps from the server environment (model-policy-env.ts, strict, no defaults);
 *   - a provider key in WORKFORCE_OPENAI_API_KEY (checked present, never read into logs);
 *   - the AI feature access check (ai-feature-access.ts, owner decisions 16 December 2026) as the authorize step,
 *     asked on every model call. This runtime serves the Assistant and the Agent Teams, so it asks for
 *     `workforce_run`, which needs a paid plan; a lapsed plan stops at the next call. Free deterministic workflows remain local. Hosted Smart Task AI and FAQ processing require paid admission, too.
 *
 * This builds configuration only. It makes no model call, and the runtime still needs a business-scoped run before
 * any call can happen.
 */
import { readModelPolicy, describeModelPolicyProblem, type ModelPolicyProblem } from './model-policy-env.ts';
import { createAiFeatureAccess } from './ai-feature-access.ts';
import type { PaidPlanEntitlement } from './paid-plan-entitlement.ts';
import type { TenantModelDeps } from './tenant-model-provider.ts';
import { readReasoningEffort } from './model-provider.ts';

export type ModelDraftConfig = Omit<TenantModelDeps, 'companyId' | 'allowance'> & { env: Record<string, string | undefined>; authorizeBeforeRun?: (companyId: string) => Promise<boolean>; authorizeActor?: (companyId: string, actorId: string) => Promise<boolean>; resolveTeamAgent?: TeamAgentResolver; authorizeBusinessActor?: (companyId: string, actorId: string) => Promise<boolean> };

/** Current native owner/admin and one active coordinator; returns its persisted roster identity. */
export type TeamAgentResolver = (companyId: string, actorId: string, teamId: string, roleId: string) => Promise<string | null>;

export type ModelDraftProblem = ModelPolicyProblem | 'key_missing' | 'reasoning_effort_invalid' | 'domain_policy_missing';

export type ModelDraftResult = { ok: true; draft: ModelDraftConfig } | { ok: false; problem: ModelDraftProblem };

export interface ModelDraftDeps {
  pool: TenantModelDeps['pool'];
  entitlement: PaidPlanEntitlement;
  authorizeActor?: (companyId: string, actorId: string) => Promise<boolean>;
  resolveTeamAgent?: TeamAgentResolver;
  authorizeBusinessActor?: (companyId: string, actorId: string) => Promise<boolean>;
  redact: TenantModelDeps['redact'];
  fetch?: TenantModelDeps['fetch'];
  sleep?: TenantModelDeps['sleep'];
  resolveTokenPolicy?: TenantModelDeps['resolveTokenPolicy'];
}

export function buildModelDraft(env: Record<string, string | undefined>, deps: ModelDraftDeps): ModelDraftResult {
  if (env.WORKFORCE_MODEL_DOMAIN_POLICY_REQUIRED === 'true' && typeof deps.resolveTokenPolicy !== 'function') return { ok:false, problem:'domain_policy_missing' };
  const policy = readModelPolicy(env);
  if (policy.ok === false) return { ok: false, problem: policy.problem };
  const key = env.WORKFORCE_OPENAI_API_KEY;
  if (typeof key !== 'string' || key.trim() === '') return { ok: false, problem: 'key_missing' };
  if (readReasoningEffort(env) === null) return { ok: false, problem: 'reasoning_effort_invalid' };
  const access = createAiFeatureAccess({ entitlement: deps.entitlement });
  // Share the current paid entitlement predicate between admission and dispatch.
  const authorizePaid = async (companyId: string): Promise<boolean> => {
    try { return (await access.allowed(companyId, 'workforce_run')) === true; }
    catch { return false; }
  };
  const draft: ModelDraftConfig = {
    env,
    pool: deps.pool,
    policy: policy.policy,
    redact: deps.redact,
    ...(deps.resolveTokenPolicy ? { resolveTokenPolicy: deps.resolveTokenPolicy } : {}),
    ...(deps.authorizeActor ? { authorizeActor: deps.authorizeActor } : {}),
    ...(deps.resolveTeamAgent ? { resolveTeamAgent: deps.resolveTeamAgent } : {}),
    ...(deps.authorizeBusinessActor ? { authorizeBusinessActor: deps.authorizeBusinessActor } : {}),
    ...(deps.fetch !== undefined ? { fetch: deps.fetch } : {}),
    ...(deps.sleep !== undefined ? { sleep: deps.sleep } : {}),
    // Assistant and Agent Teams: paid plan only. Compose adds its own live run, scope and control checks around this.
    authorizeBeforeRun: authorizePaid,
    authorize: authorizePaid,
  };
  return { ok: true, draft };
}

/** A safe line for logs: names what is missing, never echoes a value. */
export function describeModelDraftProblem(problem: ModelDraftProblem): string {
  if (problem === 'domain_policy_missing') return 'Required trusted domain token policy resolver is unavailable';
  if (problem === 'key_missing') return 'AI provider key is missing (WORKFORCE_OPENAI_API_KEY)';
  if (problem === 'reasoning_effort_invalid') return 'AI reasoning effort is not an allowed value (WORKFORCE_MODEL_REASONING_EFFORT)';
  return describeModelPolicyProblem(problem);
}
