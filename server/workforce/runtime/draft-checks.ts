/**
 * Deterministic draft checks.
 *
 * Ported from the Titan Assurance engine (Workforce-Source/port/guardrails/
 * assurance-engine-v2.3.3: DeterministicValidationPipeline, StructuredResponseValidator,
 * CoreRulePack and the industry rule packs). These are plain rules with no model
 * call: a draft's figures and dates are checked against fixed limits before an
 * agent's draft is shown or a tool is called.
 *
 * What native already has: server/services/ai-runtime/guardrail.ts screens blocked
 * terms only. Nothing checks that a quote amount is not negative, that a discount
 * is between 0 and 100, or that a job's end is not before its start.
 *
 * This module is standalone. Wiring it into the teams' tool dispatch or the
 * Assistant's draft path is left to those lanes (#489, #474).
 */

export type FindingSeverity = "hard" | "soft";

export interface DraftFinding {
  code: string;
  severity: FindingSeverity;
  passed: boolean;
  message: string;
  metadata: Record<string, unknown>;
}

export interface DraftCheckResult {
  status: "passed" | "failed";
  hardFailures: number;
  findings: DraftFinding[];
  rulePackKey?: string;
  rulePackVersion?: string;
}

export interface NumericLimit {
  min?: number;
  max?: number;
}

export interface DateOrdering {
  start: string;
  end: string;
}

export type ExternalOperator = "required" | "non_negative" | "range" | "date_order" | "equals" | "in";

export interface ExternalRule {
  id?: string;
  operator: string;
  field?: string;
  start?: string;
  end?: string;
  min?: number;
  max?: number;
  value?: unknown;
  values?: unknown[];
  severity?: FindingSeverity;
  message?: string;
}

export interface RuleSet {
  requireEvidenceForClaims?: boolean;
  numericThresholds?: Record<string, NumericLimit>;
  contextNumericThresholds?: Record<string, NumericLimit>;
  contextDateOrderings?: DateOrdering[];
  externalRules?: ExternalRule[];
  externalRuleSource?: { sourceKey?: string; jurisdiction?: string; version?: string; contentHash?: string };
}

export interface RulePack {
  key: string;
  version: string;
  rules: RuleSet;
}

const CORE_RULES: RuleSet = {
  requireEvidenceForClaims: true,
  numericThresholds: { confidence: { min: 0, max: 1 } },
};

function pack(key: string, thresholds: Record<string, NumericLimit>, orderings: DateOrdering[] = []): RulePack {
  return {
    key,
    version: "1.0.0",
    rules: { ...CORE_RULES, contextNumericThresholds: thresholds, contextDateOrderings: orderings },
  };
}

const PERCENT: NumericLimit = { min: 0, max: 100 };
const NON_NEGATIVE: NumericLimit = { min: 0 };

/** The donor's rule packs, keyed as the donor keyed them. */
export const RULE_PACKS: Readonly<Record<string, RulePack>> = Object.freeze({
  "core.v1": pack("core.v1", {}),
  "field_home_services.v1": pack(
    "field_home_services.v1",
    { quote_amount: NON_NEGATIVE, invoice_amount: NON_NEGATIVE, quantity: NON_NEGATIVE, discount_percent: PERCENT },
    [{ start: "scheduled_start_at", end: "scheduled_end_at" }],
  ),
  "booking_hire.v1": pack(
    "booking_hire.v1",
    { rate: NON_NEGATIVE, quantity: NON_NEGATIVE, deposit_amount: NON_NEGATIVE, discount_percent: PERCENT },
    [{ start: "hire_start_at", end: "hire_end_at" }],
  ),
  "fitness_wellness.v1": pack(
    "fitness_wellness.v1",
    { session_price: NON_NEGATIVE, duration_minutes: NON_NEGATIVE, capacity: NON_NEGATIVE, discount_percent: PERCENT },
    [{ start: "session_start_at", end: "session_end_at" }],
  ),
  "salon_beauty.v1": pack(
    "salon_beauty.v1",
    { service_price: NON_NEGATIVE, duration_minutes: NON_NEGATIVE, quantity: NON_NEGATIVE, discount_percent: PERCENT },
    [{ start: "appointment_start_at", end: "appointment_end_at" }],
  ),
  "property_hospitality.v1": pack(
    "property_hospitality.v1",
    { nightly_rate: NON_NEGATIVE, deposit_amount: NON_NEGATIVE, guest_count: NON_NEGATIVE, occupancy_percent: PERCENT },
    [{ start: "check_in_at", end: "check_out_at" }],
  ),
  "automotive.v1": pack("automotive.v1", {
    estimate_amount: NON_NEGATIVE,
    odometer_km: NON_NEGATIVE,
    labour_hours: NON_NEGATIVE,
    parts_quantity: NON_NEGATIVE,
  }),
  "facilities.v1": pack(
    "facilities.v1",
    { contract_value: NON_NEGATIVE, quantity: NON_NEGATIVE, compliance_percent: PERCENT },
    [{ start: "service_start_at", end: "service_end_at" }],
  ),
  "ecommerce.v1": pack("ecommerce.v1", {
    price: NON_NEGATIVE,
    quantity: NON_NEGATIVE,
    shipping_amount: NON_NEGATIVE,
    discount_percent: PERCENT,
    tax_percent: PERCENT,
  }),
});

export function resolveRulePack(key: string): RulePack {
  const found = RULE_PACKS[key.trim().toLowerCase()];
  if (!found) throw new Error(`unknown_rule_pack: ${key}`);
  return found;
}

const NUMERIC_STRING = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/;

function isNumeric(value: unknown): boolean {
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "string" && NUMERIC_STRING.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Reads a dot path. Missing segments give undefined, as the donor's get() gave null. */
export function getPath(data: unknown, path: string): unknown {
  let value: unknown = data;
  for (const segment of path.split(".")) {
    if (!isRecord(value) || !Object.prototype.hasOwnProperty.call(value, segment)) return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}

/** Epoch milliseconds, or null when the value can't be read as a time. Numbers are epoch seconds, as in the donor. */
function toInstant(value: unknown): number | null {
  if (isNumeric(value)) return Math.trunc(Number(value)) * 1000;
  if (typeof value !== "string" || value.trim() === "") return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function finding(code: string, severity: FindingSeverity, message: string, metadata: Record<string, unknown> = {}): DraftFinding {
  return { code, severity, passed: false, message, metadata };
}

function summarise(findings: DraftFinding[]): DraftCheckResult {
  const hardFailures = findings.filter((f) => f.severity === "hard" && !f.passed).length;
  return { status: hardFailures > 0 ? "failed" : "passed", hardFailures, findings };
}

function checkLimits(
  data: unknown,
  limits: Record<string, NumericLimit>,
  codes: { min: string; max: string; invalid?: string },
  findings: DraftFinding[],
): void {
  for (const [path, limit] of Object.entries(limits)) {
    const value = getPath(data, path);
    if (value === undefined || value === null) continue;
    if (!isNumeric(value)) {
      if (codes.invalid) findings.push(finding(codes.invalid, "hard", path, { actual: value }));
      continue;
    }
    const actual = Number(value);
    if (limit.min !== undefined && actual < limit.min) {
      findings.push(finding(codes.min, "hard", path, { actual, minimum: limit.min }));
    }
    if (limit.max !== undefined && actual > limit.max) {
      findings.push(finding(codes.max, "hard", path, { actual, maximum: limit.max }));
    }
  }
}

const REQUIRED_KEYS = ["answer", "confidence", "claims", "evidence", "risks", "assumptions"] as const;

/**
 * Checks a structured model answer: required keys, confidence between 0 and 1,
 * list fields are lists, and (when asked) every claim points at evidence that exists.
 */
export function validateStructuredResponse(response: Record<string, unknown>, rules: RuleSet = {}): DraftCheckResult {
  const findings: DraftFinding[] = [];
  if (typeof response._parse_error === "string" && response._parse_error !== "") {
    findings.push(finding("provider_response_parse_error", "hard", "Provider response was not valid structured JSON."));
  }
  for (const key of REQUIRED_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(response, key)) {
      findings.push(finding("schema_missing_key", "hard", `Missing response key: ${key}`, { key }));
    }
  }
  const confidence = response.confidence;
  if (confidence !== undefined && confidence !== null && (!isNumeric(confidence) || Number(confidence) < 0 || Number(confidence) > 1)) {
    findings.push(finding("confidence_out_of_range", "hard", "Confidence must be between 0 and 1."));
  }
  for (const key of ["claims", "evidence", "risks", "assumptions"]) {
    if (Object.prototype.hasOwnProperty.call(response, key) && !Array.isArray(response[key])) {
      findings.push(finding("schema_invalid_type", "hard", `${key} must be an array.`, { key }));
    }
  }
  if (rules.requireEvidenceForClaims) {
    const evidenceIds = new Set<string>();
    for (const item of Array.isArray(response.evidence) ? response.evidence : []) {
      if (isRecord(item) && item.id !== undefined && item.id !== null) evidenceIds.add(String(item.id));
    }
    (Array.isArray(response.claims) ? response.claims : []).forEach((claim, index) => {
      const ids = isRecord(claim) && Array.isArray(claim.evidence_ids) ? claim.evidence_ids : [];
      if (!ids.some((id) => evidenceIds.has(String(id)))) {
        findings.push(finding("claim_without_evidence", "hard", "Claim has no valid evidence reference.", { claim_index: index }));
      }
    });
  }
  return summarise(findings);
}

/** Structured checks plus the answer's own numeric limits (confidence 0 to 1 in core). */
export function validateCandidate(response: Record<string, unknown>, rules: RuleSet = {}): DraftCheckResult {
  const findings = [...validateStructuredResponse(response, rules).findings];
  checkLimits(response, rules.numericThresholds ?? {}, { min: "numeric_minimum", max: "numeric_maximum" }, findings);
  return summarise(findings);
}

function evaluateExternalRule(rule: ExternalRule, context: unknown, source: RuleSet["externalRuleSource"]): DraftFinding | null {
  const operator = String(rule.operator ?? "").trim().toLowerCase();
  const severity: FindingSeverity = rule.severity === "soft" ? "soft" : "hard";
  const field = String(rule.field ?? "").trim();
  const metadata: Record<string, unknown> = {
    rule_id: String(rule.id ?? operator).trim(),
    operator,
    source_key: source?.sourceKey ?? null,
    jurisdiction: source?.jurisdiction ?? null,
    version: source?.version ?? null,
    content_hash: source?.contentHash ?? null,
  };
  const fail = (code: string, message: string, extra: Record<string, unknown> = {}) =>
    finding(code, severity, message, { ...metadata, ...extra });

  if (operator === "date_order") {
    const startPath = String(rule.start ?? "").trim();
    const endPath = String(rule.end ?? "").trim();
    const start = getPath(context, startPath);
    const end = getPath(context, endPath);
    if (start === undefined || start === null || end === undefined || end === null) return null;
    const startMs = toInstant(start);
    const endMs = toInstant(end);
    if (startMs === null || endMs === null || startMs > endMs) {
      return fail("external_date_order", rule.message ?? `${startPath} must not be after ${endPath}.`, { start, end });
    }
    return null;
  }

  const value = field !== "" ? getPath(context, field) : undefined;
  if (operator === "required") {
    const empty = value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
    return empty ? fail("external_required", rule.message ?? `${field} is required.`) : null;
  }
  if (value === undefined || value === null) return null;

  switch (operator) {
    case "non_negative":
      return !isNumeric(value) || Number(value) < 0
        ? fail("external_non_negative", rule.message ?? `${field} must be non-negative.`, { actual: value })
        : null;
    case "range":
      return !isNumeric(value) ||
        (rule.min !== undefined && Number(value) < rule.min) ||
        (rule.max !== undefined && Number(value) > rule.max)
        ? fail("external_range", rule.message ?? `${field} is outside the allowed range.`, {
            actual: value,
            min: rule.min ?? null,
            max: rule.max ?? null,
          })
        : null;
    case "equals":
      return value !== rule.value
        ? fail("external_equals", rule.message ?? `${field} does not equal the required value.`, { actual: value })
        : null;
    case "in": {
      const allowed = Array.isArray(rule.values) ? rule.values : [];
      return !allowed.includes(value)
        ? fail("external_in", rule.message ?? `${field} is not an allowed value.`, { actual: value, allowed })
        : null;
    }
    default:
      return fail("external_unknown_operator", "Unsupported external deterministic operator.");
  }
}

/**
 * Checks the facts a draft rests on (the tool's params or the job's context)
 * against a rule pack: numeric limits, start-before-end dates and any external
 * declarative rules. Pass a structured model answer as `response` to check it too;
 * leave it out to check the context alone.
 */
export function checkDraftFacts(
  context: Record<string, unknown>,
  rulePack: RulePack | string,
  response?: Record<string, unknown>,
): DraftCheckResult {
  const chosen = typeof rulePack === "string" ? resolveRulePack(rulePack) : rulePack;
  const rules = chosen.rules;
  const findings: DraftFinding[] = response ? [...validateCandidate(response, rules).findings] : [];

  checkLimits(
    context,
    rules.contextNumericThresholds ?? {},
    { min: "context_numeric_minimum", max: "context_numeric_maximum", invalid: "context_numeric_invalid" },
    findings,
  );

  for (const ordering of rules.contextDateOrderings ?? []) {
    if (!ordering.start || !ordering.end) continue;
    const start = getPath(context, ordering.start);
    const end = getPath(context, ordering.end);
    if (start === undefined || start === null || end === undefined || end === null) continue;
    const startMs = toInstant(start);
    const endMs = toInstant(end);
    if (startMs === null || endMs === null) {
      findings.push(finding("context_date_invalid", "hard", `${ordering.start} -> ${ordering.end}`));
      continue;
    }
    if (startMs > endMs) {
      findings.push(finding("context_date_order_invalid", "hard", `${ordering.start} must not be after ${ordering.end}`, { start, end }));
    }
  }

  for (const rule of rules.externalRules ?? []) {
    const result = evaluateExternalRule(rule, context, rules.externalRuleSource);
    if (result) findings.push(result);
  }

  return { ...summarise(findings), rulePackKey: chosen.key, rulePackVersion: chosen.version };
}
