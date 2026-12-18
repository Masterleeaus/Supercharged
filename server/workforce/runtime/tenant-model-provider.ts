/**
 * Tenant-pinned composition of the existing priced budget and text transport.
 * Only trusted runtime code may supply company, run authorization, approved
 * pricing and scoped redaction. Not a mounted provider or permission grant.
 */
import { withTenant, type TenantPool } from '../../infrastructure/database/tenant-context.ts';
import { createModelBudgetPort } from './model-budget.mjs';
import { createOpenAIModelProvider, type ModelDeps, type ModelProvider, type ModelRequest, type ModelResult } from './model-provider.ts';

/** The allowance a model call spends: the Assistant, Agent Teams or free Smart Task setup (#1089). */
export type ModelAllowance = 'assistant' | 'team' | 'smart_task';
/** One allowance's cap per business for a UTC day or UTC calendar month. */
export interface ModelAllowanceCap {
  period: 'day' | 'month';
  maxTokens: number;
  maxMicros: number;
}
export interface ApprovedModelPolicy {
  model: string;
  inputMicrosPerMillion: number;
  outputMicrosPerMillion: number;
  maxRunTokens: number;
  maxRunMicros: number;
  /** Only allowances listed here may spend; a call for any other allowance never builds a provider. */
  caps: Readonly<Partial<Record<ModelAllowance, ModelAllowanceCap>>>;
}
export interface TenantModelDeps extends Pick<ModelDeps, 'redact' | 'fetch' | 'sleep' | 'resolveTokenPolicy'> {
  pool: TenantPool;
  companyId: string;
  policy: ApprovedModelPolicy;
  /** Chosen by trusted runtime code from the run, never from a request body. */
  allowance: ModelAllowance;
  /** Verify live scope, actor, consent and run/turn identity, not request claims. */
  authorize(companyId: string, runId: string, callId: string): Promise<boolean>;
}

export function createTenantModelProvider(env: Record<string, string | undefined>, deps: TenantModelDeps): ModelProvider | null {
  if (env.WORKFORCE_MODEL_ENABLED !== 'true') return null;
  const { companyId, pool, authorize, redact } = deps;
  const cap = typeof deps.allowance === 'string' && Object.hasOwn(deps.policy?.caps ?? {}, deps.allowance) ? deps.policy.caps[deps.allowance] : undefined;
  if (!cap) return null;
  if (typeof companyId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(companyId) ||
      typeof pool?.connect !== 'function' || typeof authorize !== 'function' || typeof redact !== 'function' ||
      !deps.policy || deps.policy.model !== env.WORKFORCE_OPENAI_MODEL?.trim()) return null;
  const allowed = async (runId: string, callId: string): Promise<boolean> =>
    (await authorize(companyId, runId, callId)) === true;
  let budget: ModelDeps['budget'];
  try {
    const ledger = createModelBudgetPort(companyId,
      <T>(work: (client: import('../../infrastructure/database/tenant-context.ts').TenantQueryClient) => Promise<T>) =>
        withTenant(pool, companyId, work, { appRole: 'desk_app' }), {
        model: deps.policy.model,
        inputMicrosPerMillion: deps.policy.inputMicrosPerMillion,
        outputMicrosPerMillion: deps.policy.outputMicrosPerMillion,
        maxRunTokens: deps.policy.maxRunTokens,
        maxRunMicros: deps.policy.maxRunMicros,
        pool: deps.allowance,
        period: cap.period,
        maxPeriodTokens: cap.maxTokens,
        maxPeriodMicros: cap.maxMicros,
      });
    budget = {
      async reserve(request) {
        if (request.companyId !== companyId || !(await allowed(request.runId, request.callId))) return null;
        // withTenant resolves only after reservation commit; never enclose
        // transport dispatch in the SQL transaction. Settlement must still
        // account for a dispatched call if authorization is later revoked.
        return ledger.reserve(request);
      },
    };
  } catch { return null; }
  const provider = createOpenAIModelProvider(env, { budget, redact, fetch: deps.fetch, sleep: deps.sleep, resolveTokenPolicy: deps.resolveTokenPolicy,
    beforeDispatch: (co,run,call) => co === companyId ? allowed(run,call) : Promise.resolve(false) });
  if (!provider) return null;
  return Object.freeze({
    version: provider.version,
    model: provider.model,
    async complete(request: ModelRequest): Promise<ModelResult> {
      if (!request || request.companyId !== companyId ||
          typeof request.runId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(request.runId) ||
          typeof request.callId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(request.callId)) {
        return { ok: false, reason: 'invalid_input' };
      }
      // Snapshot primitives before asynchronous authorization to avoid scope drift.
      const snapshot = { ...request };
      try {
        if (!(await allowed(snapshot.runId, snapshot.callId))) return { ok: false, reason: 'invalid_input' };
      } catch { return { ok: false, reason: 'unavailable' }; }
      const result = await provider.complete(snapshot);
      if (!result.ok) return result;
      try {
        if (!(await allowed(snapshot.runId, snapshot.callId))) return { ok: false, reason: 'unavailable' };
        const text = await redact(companyId, result.text);
        if (typeof text !== 'string' || !text.trim()) return { ok: false, reason: 'redaction_failed' };
        return { ...result, text };
      } catch { return { ok: false, reason: 'redaction_failed' }; }
    },
  });
}
