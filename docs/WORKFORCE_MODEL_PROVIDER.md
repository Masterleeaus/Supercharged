# Workforce model provider (MVP #710)

This is a transport foundation, not a mounted AI feature. Assistant, Smart Tasks and Agent Teams must use the same runtime; no direct provider calls from those modules.

## Configuration (disabled until runtime integration)

- WORKFORCE_MODEL_ENABLED: literal true enables adapter construction only.
- WORKFORCE_OPENAI_API_KEY: provision as an owner-managed secret. No default or reuse of legacy keys.
- WORKFORCE_OPENAI_MODEL: explicit approved Chat Completions model identifier; no default.
- WORKFORCE_MODEL_TIMEOUT_MS: 100–30000, default 10000.

Fixed HTTPS endpoint, no redirects, no tool definitions, no raw provider error returned. The adapter sets store=false, which does not itself guarantee zero provider retention. Review provider data terms and tenant consent before staging.

## Integration contract

- Obtain company and run from authenticated, authorized runtime records, never model output or client tenant fields. Load context within that scope. Supply a real company-aware redactor. The adapter checks scope syntax, not membership.
- Implement ModelBudgetPort using the durable, atomic company/run budget authority and an owner-approved price table for the configured model. Before each attempt reserve input allowance and max output, including spend; reject unknown price/configuration. The byte-based input allowance is intentionally conservative but not a verified tokenizer upper bound. Enforce the actual model/token policy; fail closed on usage overflow. Persist reservation and receipt keyed by unique call/attempt identity, including safe reconciliation after process failure. Null usage means unknown billed usage, never zero: retain worst-case reservation until reconciliation.
- Settle actual known usage and release only unused reservation. Avoid double charging in recordTokens when integrating with the run engine. If settlement fails, deny result delivery and keep reservation for recovery.
- Only HTTP 429 can retry, at most once, with a fresh budget reservation; ambiguous network/timeout/5xx failures do not retry. Provider outputs are untrusted text, never tool calls or approvals. Redact/validate output before exposure or logging.
- Wire compose, health and authorized run execution separately after durable budget integration; until then core workflow is unaffected and AI remains unavailable. Test real staging with owner-configured key, two-company denial, exhaustion and outage before claiming MVP AI readiness.

## Verification

Run node --experimental-transform-types --test tests/workforce/model-provider.test.mjs. These are mock transport and budget-port tests, not provider or real PostgreSQL integration tests. No production key is required. Revert the isolated PR to remove the adapter; no migration or deployment.
