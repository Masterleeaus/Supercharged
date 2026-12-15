// #710: persistent priced model reservations. No provider calls or runtime activation.
// transact(callback) MUST commit a fresh restricted tenant-pinned READ COMMITTED transaction
// before resolving, and roll back on error. Derive company and policy from trusted server state.
// All model callers for this company must share this authority; never double-charge recordTokens.
export function createModelBudgetPort(companyId, transact, policy) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const integer = (n, min = 0) => Number.isSafeInteger(n) && n >= min;
  const outcomes = new Set(["success","rate_limited","unavailable","invalid_response","usage_exceeded","incomplete"]);
  if (typeof companyId !== "string" || !uuid.test(companyId) || typeof transact !== "function" || !policy ||
      typeof policy.model !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(policy.model) ||
      !integer(policy.inputMicrosPerMillion,1) || !integer(policy.outputMicrosPerMillion,1) ||
      !integer(policy.maxRunTokens,1) || !integer(policy.maxRunMicros,1) ||
      !integer(policy.maxCompanyDayTokens,1) || !integer(policy.maxCompanyDayMicros,1)) throw new TypeError("invalid model budget configuration");
  const cfg = Object.freeze({...policy});
  const charge = (input, output) => (BigInt(input)*BigInt(cfg.inputMicrosPerMillion)+BigInt(output)*BigInt(cfg.outputMicrosPerMillion)+999999n)/1000000n;
  const decode = value => {
    if (typeof value !== "string" || !/^(0|[1-9][0-9]*)$/.test(value)) throw new Error("invalid persisted budget total");
    return BigInt(value);
  };
  const lock = async db => {
    const result = await db.query("SELECT current_setting('app.company_id',true) AS company_id,current_setting('transaction_isolation') AS isolation",[]);
    if (result.rows.length !== 1 || result.rows[0].company_id !== companyId || result.rows[0].isolation !== "read committed") throw new Error("tenant-pinned read committed transaction required");
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text,710))",[companyId]);
  };
  return Object.freeze({
    async reserve(request) {
      if (!request || request.companyId !== companyId || request.model !== cfg.model ||
          typeof request.runId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(request.runId) ||
          typeof request.callId !== "string" || !uuid.test(request.callId) ||
          ![1,2].includes(request.attempt) || !integer(request.maxInputTokens,1) || request.maxInputTokens > 12256 ||
          !integer(request.maxOutputTokens,1) || request.maxOutputTokens > 2048) return null;
      const {runId,callId,attempt,maxInputTokens,maxOutputTokens} = request;
      const key = [companyId,runId,callId,attempt];
      const tokens = BigInt(maxInputTokens)+BigInt(maxOutputTokens);
      const micros = charge(maxInputTokens,maxOutputTokens);
      const inserted = await transact(async db => {
        await lock(db);
        // Classify the reservation at lock acquisition, not transaction start.
        // A single UTC bucket is reused even if midnight passes before INSERT.
        const clock = await db.query("SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD') AS budget_day",[]);
        const day = clock.rows[0]?.budget_day;
        if (clock.rows.length !== 1 || typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
            !Number.isFinite(Date.parse(day + "T00:00:00Z")) || new Date(day + "T00:00:00Z").toISOString().slice(0,10) !== day) throw new Error("invalid UTC budget day");
        if (attempt === 2) {
          const previous = await db.query("SELECT 1 FROM public.workforce_model_budget WHERE company_id=$1 AND run_id=$2 AND call_id=$3 AND attempt=1 AND outcome='rate_limited' AND model=$4 AND max_input_tokens=$5 AND max_output_tokens=$6",[companyId,runId,callId,cfg.model,maxInputTokens,maxOutputTokens]);
          if (previous.rows.length !== 1) return false;
        }
        const sum = await db.query("SELECT COALESCE(SUM(accounted_tokens) FILTER (WHERE run_id=$2),0)::text AS run_tokens, COALESCE(SUM(accounted_micros) FILTER (WHERE run_id=$2),0)::text AS run_micros, COALESCE(SUM(accounted_tokens) FILTER (WHERE budget_day=$3::date),0)::text AS day_tokens, COALESCE(SUM(accounted_micros) FILTER (WHERE budget_day=$3::date),0)::text AS day_micros FROM public.workforce_model_budget WHERE company_id=$1 AND (run_id=$2 OR budget_day=$3::date)",[companyId,runId,day]);
        if (sum.rows.length !== 1) throw new Error("missing budget totals");
        const totals = sum.rows[0];
        if (decode(totals.run_tokens)+tokens > BigInt(cfg.maxRunTokens) || decode(totals.run_micros)+micros > BigInt(cfg.maxRunMicros) ||
            decode(totals.day_tokens)+tokens > BigInt(cfg.maxCompanyDayTokens) || decode(totals.day_micros)+micros > BigInt(cfg.maxCompanyDayMicros)) return false;
        const result = await db.query("INSERT INTO public.workforce_model_budget(company_id,run_id,call_id,attempt,model,max_input_tokens,max_output_tokens,input_price_micros,output_price_micros,accounted_tokens,accounted_micros,budget_day) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::date) ON CONFLICT(company_id,run_id,call_id,attempt) DO NOTHING RETURNING call_id",[...key,cfg.model,maxInputTokens,maxOutputTokens,String(cfg.inputMicrosPerMillion),String(cfg.outputMicrosPerMillion),String(tokens),String(micros),day]);
        return result.rows.length === 1;
      });
      if (!inserted) return null;
      return Object.freeze({
        async settle(receipt) {
          if (!receipt || !outcomes.has(receipt.outcome)) throw new TypeError("invalid model receipt");
          const usage = receipt.usage;
          if (usage !== null && (!usage || !integer(usage.inputTokens) || !integer(usage.outputTokens) ||
              !integer(usage.totalTokens) || BigInt(usage.inputTokens)+BigInt(usage.outputTokens) !== BigInt(usage.totalTokens))) throw new TypeError("invalid model usage");
          if (receipt.outcome === "success" && (usage === null || usage.inputTokens > maxInputTokens || usage.outputTokens > maxOutputTokens)) throw new TypeError("invalid successful usage");
          const actualTokens = usage === null ? tokens : BigInt(usage.totalTokens);
          const actualMicros = usage === null ? micros : charge(usage.inputTokens,usage.outputTokens);
          // Even an unexpected provider overrun must remain charged; future reservations fail closed.
          await transact(async db => {
            await lock(db);
            const result = await db.query("UPDATE public.workforce_model_budget SET outcome=$5,actual_input_tokens=$6,actual_output_tokens=$7,accounted_tokens=$8,accounted_micros=$9,settled_at=now() WHERE company_id=$1 AND run_id=$2 AND call_id=$3 AND attempt=$4 AND outcome IS NULL RETURNING call_id",[...key,receipt.outcome,usage===null?null:String(usage.inputTokens),usage===null?null:String(usage.outputTokens),String(actualTokens),String(actualMicros)]);
            if (result.rows.length !== 1) throw new Error("reservation missing or already settled");
          });
        }
      });
    }
  });
}
