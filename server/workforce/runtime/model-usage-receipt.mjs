// #710/#737: read the existing priced ledger, not another usage store.
// The caller supplies an authorized, tenant-pinned transaction and persisted call identity.
// A reservation is not proof of dispatch; accounted price is not a provider invoice.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RUN = /^[A-Za-z0-9._:-]{1,128}$/;
const OUTCOMES = new Set(['success','rate_limited','unavailable','invalid_response','usage_exceeded','incomplete']);
function count(value) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,39})$/.test(value)) throw Error('Invalid model usage receipt count');
  return BigInt(value);
}
export async function inspectModelCallReceipt(db, companyId, runId, callId) {
  if (typeof companyId !== 'string' || !UUID.test(companyId) ||
      typeof runId !== 'string' || !RUN.test(runId) ||
      typeof callId !== 'string' || !UUID.test(callId)) throw TypeError('Invalid model receipt identity');
  const scope = await db.query("SELECT current_setting('app.company_id',true) AS company_id", []);
  if (scope.rows.length !== 1 || scope.rows[0].company_id !== companyId) throw Error('Model receipt tenant scope mismatch');
  const result = await db.query(`SELECT company_id,run_id,call_id,attempt,outcome,
    accounted_tokens::text,accounted_micros::text,
    actual_input_tokens::text,actual_output_tokens::text
    FROM public.workforce_model_budget
    WHERE company_id=$1 AND run_id=$2 AND call_id=$3 ORDER BY attempt`, [companyId,runId,callId]);
  const rows = result.rows;
  if (rows.length === 0) return null;
  if (rows.length > 2) throw Error('Invalid model receipt attempt count');
  let tokens=0n, micros=0n, input=0n, output=0n, priced=0n, known=0, settled=0;
  const attempts = [];
  for (const [index,row] of rows.entries()) {
    if (row.company_id !== companyId || row.run_id !== runId || row.call_id !== callId ||
        row.attempt !== index+1 || (index===1 && rows[0].outcome !== 'rate_limited') ||
        (row.outcome !== null && !OUTCOMES.has(row.outcome))) throw Error('Invalid model receipt attempt');
    const accountedTokens = count(row.accounted_tokens), accountedMicros = count(row.accounted_micros);
    tokens += accountedTokens; micros += accountedMicros;
    const hasUsage = row.actual_input_tokens !== null && row.actual_output_tokens !== null;
    if ((row.actual_input_tokens === null) !== (row.actual_output_tokens === null) ||
        (hasUsage && row.outcome === null) || (!hasUsage && row.outcome === 'success')) throw Error('Invalid model receipt usage');
    if (row.outcome !== null) settled++;
    if (hasUsage) {
      const i=count(row.actual_input_tokens), o=count(row.actual_output_tokens);
      if (i+o !== accountedTokens) throw Error('Model receipt usage mismatch');
      input+=i; output+=o; priced+=accountedMicros; known++;
    }
    attempts.push(Object.freeze({attempt:row.attempt,outcome:row.outcome,usageKnown:hasUsage}));
  }
  // Decimal strings preserve exact integer values across JSON and large totals.
  const knownUsage = known ? Object.freeze({inputTokens:String(input),outputTokens:String(output),totalTokens:String(input+output),pricedMicros:String(priced)}) : null;
  return Object.freeze({
    attempts:Object.freeze(attempts), reservationCount:rows.length, settledCount:settled,
    knownUsageAttempts:known, unknownUsageAttempts:rows.length-known,
    accountedTokens:String(tokens), accountedMicros:String(micros),
    // Complete for recorded attempts only; a rate-limited call may still retry.
    knownUsage, allRecordedUsage:known===rows.length ? knownUsage : null,
    // Only a transport observation can establish dispatch count, and only
    // billing reconciliation can establish the actual invoiced charge.
    providerCalls:null, billedMicros:null,
  });
}
