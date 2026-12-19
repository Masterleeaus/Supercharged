/**
 * Approved model price and spend caps from trusted server configuration (issues 710, 1089).
 *
 * The priced model budget (model-budget.mjs) needs an owner-approved price table and caps for the one
 * configured model. This reads them from the server environment, strictly: every value must be present,
 * a plain positive whole number, and the model name must match WORKFORCE_OPENAI_MODEL. Anything missing or
 * malformed returns null, and the model stays off. There are no defaults, because a guessed price or cap
 * would let the AI spend money nobody approved.
 *
 * Settings (all required when WORKFORCE_MODEL_ENABLED is true):
 *   WORKFORCE_MODEL_INPUT_MICROS_PER_MILLION   price of one million input tokens, in millionths of a dollar
 *   WORKFORCE_MODEL_OUTPUT_MICROS_PER_MILLION  price of one million output tokens, in millionths of a dollar
 *   WORKFORCE_MODEL_MAX_RUN_TOKENS             most tokens one run may use
 *   WORKFORCE_MODEL_MAX_RUN_MICROS             most one run may spend, in millionths of a dollar
 *   WORKFORCE_MODEL_ASSISTANT_MONTH_TOKENS     most tokens one business's Assistant may use in a UTC calendar month
 *   WORKFORCE_MODEL_ASSISTANT_MONTH_MICROS     most one business's Assistant may spend in a UTC calendar month
 *   WORKFORCE_MODEL_TEAMS_MONTH_TOKENS         most tokens one business's Agent Teams may use in a UTC calendar month
 *   WORKFORCE_MODEL_TEAMS_MONTH_MICROS         most one business's Agent Teams may spend in a UTC calendar month
 *
 * Legacy-only compatibility settings above are not the commercial contract. Commercial pricing uses
 * the four common price/run settings; monthly caps are read from the shared company ledger policy.
 * No fixed monthly amounts are approved here. Never infer funding or a company budget from these values.
 *
 * This only reads configuration. It grants no entitlement, mounts nothing and makes no model call.
 */
import type { ApprovedModelPolicy } from './tenant-model-provider.ts';

/** Upper bound for any single setting: ten million dollars in micros, or ten billion tokens. */
const MAX_SETTING = 10_000_000_000_000;

const KEYS = {
  inputMicrosPerMillion: 'WORKFORCE_MODEL_INPUT_MICROS_PER_MILLION',
  outputMicrosPerMillion: 'WORKFORCE_MODEL_OUTPUT_MICROS_PER_MILLION',
  maxRunTokens: 'WORKFORCE_MODEL_MAX_RUN_TOKENS',
  maxRunMicros: 'WORKFORCE_MODEL_MAX_RUN_MICROS',
  assistantMonthTokens: 'WORKFORCE_MODEL_ASSISTANT_MONTH_TOKENS',
  assistantMonthMicros: 'WORKFORCE_MODEL_ASSISTANT_MONTH_MICROS',
  teamsMonthTokens: 'WORKFORCE_MODEL_TEAMS_MONTH_TOKENS',
  teamsMonthMicros: 'WORKFORCE_MODEL_TEAMS_MONTH_MICROS',
} as const;

export const MODEL_POLICY_ENV_KEYS: readonly string[] = Object.freeze(Object.values(KEYS));

export type ModelPolicyProblem =
  | 'model_disabled'
  | 'model_missing'
  | { setting: string; problem: 'missing' | 'not_a_whole_number' | 'out_of_range' }
  | { setting: 'caps'; problem: 'run_cap_above_month_cap' };

export type ModelPolicyResult =
  | { ok: true; policy: ApprovedModelPolicy }
  | { ok: false; problem: ModelPolicyProblem };

/** Plain decimal digits only: no sign, exponent, decimal point, spaces inside or leading zeros. */
function wholeNumber(raw: string | undefined): number | 'missing' | 'not_a_whole_number' | 'out_of_range' {
  if (raw === undefined || raw.trim() === '') return 'missing';
  const text = raw.trim();
  if (!/^[1-9][0-9]{0,15}$/.test(text)) return 'not_a_whole_number';
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value > MAX_SETTING) return 'out_of_range';
  return value;
}

/** Reads the approved policy, or says which setting stopped it. Never throws. */
export function readModelPolicy(env: Record<string, string | undefined>, mode: 'legacy' | 'commercial' = 'legacy'): ModelPolicyResult {
  if (!env || env.WORKFORCE_MODEL_ENABLED !== 'true') return { ok: false, problem: 'model_disabled' };
  const model = env.WORKFORCE_OPENAI_MODEL?.trim();
  if (!model || !/^[A-Za-z0-9._:-]{1,128}$/.test(model)) return { ok: false, problem: 'model_missing' };
  const values: Partial<Record<keyof typeof KEYS, number>> = {};
  for (const [field, setting] of Object.entries(KEYS) as [keyof typeof KEYS, string][]) {
    if (mode === 'commercial' && (field.startsWith('assistantMonth') || field.startsWith('teamsMonth'))) continue;
    const value = wholeNumber(env[setting]);
    if (typeof value !== 'number') return { ok: false, problem: { setting, problem: value } };
    values[field] = value;
  }
  const v = values as Record<keyof typeof KEYS, number>;
  if (mode === 'commercial') {
    // No legacy allowance may be consumed by a commercial draft. Keep the existing
    // approved price/run shape, with empty pools; the tenant commercial provider
    // resolves the actual owner cap, funding, and managed ceiling at reservation.
    return { ok: true, policy: Object.freeze({ model, inputMicrosPerMillion: v.inputMicrosPerMillion,
      outputMicrosPerMillion: v.outputMicrosPerMillion, maxRunTokens: v.maxRunTokens,
      maxRunMicros: v.maxRunMicros, caps: Object.freeze({}) }) };
  }
  // A run cap above a monthly cap is a configuration mistake: the monthly cap would silently become the run cap.
  if (v.maxRunTokens > Math.min(v.assistantMonthTokens, v.teamsMonthTokens) ||
      v.maxRunMicros > Math.min(v.assistantMonthMicros, v.teamsMonthMicros)) {
    return { ok: false, problem: { setting: 'caps', problem: 'run_cap_above_month_cap' } };
  }
  const policy: ApprovedModelPolicy = {
    model,
    inputMicrosPerMillion: v.inputMicrosPerMillion,
    outputMicrosPerMillion: v.outputMicrosPerMillion,
    maxRunTokens: v.maxRunTokens,
    maxRunMicros: v.maxRunMicros,
    caps: Object.freeze({
      assistant: Object.freeze({ period: 'month' as const, maxTokens: v.assistantMonthTokens, maxMicros: v.assistantMonthMicros }),
      team: Object.freeze({ period: 'month' as const, maxTokens: v.teamsMonthTokens, maxMicros: v.teamsMonthMicros }),
    }),
  };
  return { ok: true, policy: Object.freeze(policy) };
}

/** A safe line for logs and health: names the setting, never echoes a value. */
export function describeModelPolicyProblem(problem: ModelPolicyProblem): string {
  if (problem === 'model_disabled') return 'AI model is switched off (WORKFORCE_MODEL_ENABLED is not true)';
  if (problem === 'model_missing') return 'AI model name is missing or invalid (WORKFORCE_OPENAI_MODEL)';
  if (problem.setting === 'caps') return 'AI spend caps are inconsistent: a run cap is above a monthly cap';
  const what = problem.problem === 'missing' ? 'is missing' : problem.problem === 'out_of_range' ? 'is too large' : 'must be a positive whole number';
  return `AI setting ${problem.setting} ${what}`;
}
