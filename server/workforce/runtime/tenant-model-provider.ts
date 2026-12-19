/**
 * Tenant-pinned composition of the existing priced budget and text transport.
 * Only trusted runtime code may supply company, run authorization, approved
 * pricing and scoped redaction. Not a mounted provider or permission grant.
 */
import { withTenant, type TenantPool } from '../../infrastructure/database/tenant-context.ts';
import { createModelBudgetPort } from './model-budget.mjs';
import { createOpenAIModelProvider, MODEL_PROVIDER_VERSION, type ModelDeps, type ModelProvider, type ModelRequest, type ModelResult } from './model-provider.ts';
import type { CommercialOrigin } from './commercial-entitlement.ts';
import { commercialCredential, readCommercialAdmission, resolveCommercialAdmission, sameCommercialGrant, validCommercialProviderConfig, type CommercialProviderConfig } from './commercial-provider-policy.ts';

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
  /** Commercial mode requires trusted server configuration and a run-derived origin. */
  commercial?: CommercialProviderConfig;
  origin?: CommercialOrigin;
  policy: ApprovedModelPolicy;
  /** Chosen by trusted runtime code from the run, never from a request body. */
  allowance: ModelAllowance;
  /** Verify live scope, actor, consent and run/turn identity, not request claims. */
  authorize(companyId: string, runId: string, callId: string): Promise<boolean>;
}

export function createTenantModelProvider(env: Record<string, string | undefined>, deps: TenantModelDeps): ModelProvider | null {
  if (env.WORKFORCE_MODEL_ENABLED !== 'true') return null;
  const { companyId, pool, authorize, redact } = deps;
  if (deps.commercial !== undefined || env.WORKFORCE_MODEL_COMMERCIAL_REQUIRED === 'true') {
    return createCommercialTenantProvider(env,deps);
  }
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

/** One canonical transport and ledger for both funding modes. Explicit commercial
 * mode never uses the legacy caps or global environment key as a fallback.
 */
function createCommercialTenantProvider(env:Record<string,string|undefined>,deps:TenantModelDeps):ModelProvider|null {
  const {companyId,pool,authorize,redact,origin,allowance}=deps;
  const config=deps.commercial, model=env.WORKFORCE_OPENAI_MODEL?.trim();
  if(!validCommercialProviderConfig(config)||!model||!deps.policy||model!==deps.policy.model||
    !/^[A-Za-z0-9._:-]{1,128}$/.test(model)||typeof companyId!=='string'||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(companyId)||
    (origin!=='native'&&origin!=='plugin')||!['assistant','team','smart_task'].includes(allowance)||
    typeof pool?.connect!=='function'||typeof authorize!=='function'||typeof redact!=='function'||
    typeof deps.resolveTokenPolicy!=='function')return null;
  const pricing={model,inputMicrosPerMillion:deps.policy.inputMicrosPerMillion,outputMicrosPerMillion:deps.policy.outputMicrosPerMillion,maxRunTokens:deps.policy.maxRunTokens,maxRunMicros:deps.policy.maxRunMicros,pool:allowance};
  const transact=<T>(work:(client:import('../../infrastructure/database/tenant-context.ts').TenantQueryClient)=>Promise<T>)=>
    withTenant(pool,companyId,work,{appRole:'desk_app'});
  const allowed=(run:string,call:string)=>authorize(companyId,run,call);
  return Object.freeze({
    version:MODEL_PROVIDER_VERSION,model,
    async complete(request:ModelRequest):Promise<ModelResult>{
      if(!request||request.companyId!==companyId||typeof request.runId!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(request.runId)||
        typeof request.callId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(request.callId))
        return {ok:false,reason:'invalid_input'};
      const snapshot={...request};
      try{
        if(await allowed(snapshot.runId,snapshot.callId)!==true)return {ok:false,reason:'invalid_input'};
        const initial=await readCommercialAdmission(pool,companyId,origin,allowance,config);
        if(!initial)return {ok:false,reason:'unavailable'};
        const key=await commercialCredential(initial.grant,config);
        if(!key)return {ok:false,reason:'unavailable'};
        const ledger=createModelBudgetPort(companyId,transact,{...pricing,commercial:initial.policy,
          async resolveCommercialUnderLock(db,co){
            if(co!==companyId)return null;
            const live=await resolveCommercialAdmission(db,co,origin,allowance,config);
            return live&&sameCommercialGrant(initial.grant,live.grant)&&live.revision===initial.revision?live.policy:null;
          }});
        const liveAuthority=async(co:string,run:string,call:string):Promise<boolean>=>{
          if(co!==companyId||await allowed(run,call)!==true)return false;
          const live=await readCommercialAdmission(pool,companyId,origin,allowance,config);
          return !!live&&sameCommercialGrant(initial.grant,live.grant)&&live.revision===initial.revision&&
            live.policy.priceRevision===initial.policy.priceRevision&&
            live.policy.managedMonthlyAudMicros===initial.policy.managedMonthlyAudMicros&&
            await commercialCredential(live.grant,config)===key;
        };
        const provider=createOpenAIModelProvider({...env,WORKFORCE_OPENAI_API_KEY:key,WORKFORCE_MODEL_DOMAIN_POLICY_REQUIRED:'true'},
          {budget:{async reserve(r){return r.companyId===companyId&&await allowed(r.runId,r.callId)===true?ledger.reserve(r):null;}},
            redact,fetch:deps.fetch,sleep:deps.sleep,resolveTokenPolicy:deps.resolveTokenPolicy,beforeDispatch:liveAuthority});
        if(!provider)return {ok:false,reason:'unavailable'};
        const result=await provider.complete(snapshot);
        if(!result.ok)return result;
        if(!await liveAuthority(companyId,snapshot.runId,snapshot.callId))return {ok:false,reason:'unavailable'};
        const text=await redact(companyId,result.text);
        return typeof text==='string'&&text.trim()?{...result,text}:{ok:false,reason:'redaction_failed'};
      }catch{return {ok:false,reason:'unavailable'};}
    }
  });
}
