# Workforce model provider (MVP #710)

The native runtime mounts the authenticated reactive Assistant and explicit Sales, Operations and Finance Administration team drafts. Hosted Smart Task setup uses the shared tenant model provider and ledger and requires a paid plan; deterministic setup remains available without inference. These are integrated code paths, not proof of live provider configuration or autonomous team duty acceptance. No direct provider transport from consumer modules.

## Current commercial gate — draft implementation, not release-ready

#707/#1089 supersede older independent $8/$25 pools below. A$20 Assistant and A$50 Team are aggregate managed provider-cost caps per business per month, across every hosted AI workload. Team includes Assistant; BYOK is separate and Free has no hosted inference. The existing ledger sub-pool configuration is transitional and cannot be used for activation until tier/funding resolution and aggregate spend admission are implemented and verified. All hosted feature access and direct Smart Task setup now require paid admission; upstream signed site-origin checks and company-bound plan/funding gates remain required.

## Configuration (disabled unless explicitly configured)

- WORKFORCE_MODEL_ENABLED: literal true enables adapter construction only.
- WORKFORCE_OPENAI_API_KEY: provision as an owner-managed secret. No default or reuse of legacy keys.
- WORKFORCE_OPENAI_MODEL: explicit approved Chat Completions model identifier; no default.
- WORKFORCE_MODEL_TIMEOUT_MS: 100–30000, default 10000.
- WORKFORCE_MODEL_REASONING_EFFORT: optional; one of none, minimal, low, medium, high or xhigh (case-insensitive). Sent as `reasoning_effort` only when set. Reasoning models spend hidden reasoning tokens inside `max_completion_tokens`, so at their default effort a short draft can stop with `finish_reason: "length"` and the adapter reports `incomplete`. Leave it unset, or blank (spaces count as blank), for models without reasoning; an unknown value keeps the model off and startup logs say why. Accepted values depend on the model and are not checked at startup: a value the configured model does not take makes every call fail as unavailable (the provider answers HTTP 400). When it is set, the startup line names it so an operator can check it against the provider's model page.

Owner decision, 18 December 2026 (#710): first live setup uses `gpt-6-luna` with `WORKFORCE_MODEL_REASONING_EFFORT=low`. Prices read 17 December 2026: input 100000 and output 500000 micros per million tokens; recheck before go-live.

Owner decision, 18 December 2026 (#710, #1089), replacing the earlier $1 per business per day cap: paid AI is capped per business per month at $8 for the Assistant (`WORKFORCE_MODEL_ASSISTANT_MONTH_MICROS=8000000`) and $25 for Agent Teams (`WORKFORCE_MODEL_TEAMS_MONTH_MICROS=25000000`), the same in the app and the Front Desk plugin. Open on #1089: the currency, whether the $25 includes the $8, and whether paid Smart Task AI steps count.

### Approved price and spend caps

Read by `server/workforce/runtime/model-policy-env.ts` for the priced budget (`model-budget.mjs`). All eight are required when the model is enabled. Each must be a plain positive whole number with no default; anything missing or malformed keeps the model off. Prices and spend are in millionths of a dollar (micros).

- WORKFORCE_MODEL_INPUT_MICROS_PER_MILLION: price of one million input tokens for the configured model.
- WORKFORCE_MODEL_OUTPUT_MICROS_PER_MILLION: price of one million output tokens.
- WORKFORCE_MODEL_MAX_RUN_TOKENS and WORKFORCE_MODEL_MAX_RUN_MICROS: the most one run may use and spend.
- WORKFORCE_MODEL_ASSISTANT_MONTH_TOKENS and WORKFORCE_MODEL_ASSISTANT_MONTH_MICROS: the most one business's Assistant may use and spend in a month.
- WORKFORCE_MODEL_TEAMS_MONTH_TOKENS and WORKFORCE_MODEL_TEAMS_MONTH_MICROS: the most one business's Agent Teams may use and spend in a month.

A run cap above either monthly cap is refused. The old daily settings (`WORKFORCE_MODEL_MAX_COMPANY_DAY_*`) are no longer read; a server that only has them keeps the model off and its startup log names the missing monthly setting.

Example: a model priced at $0.15 per million input tokens and $0.60 per million output tokens uses 150000 and 600000. An $8 monthly Assistant cap per business is 8000000.

How the allowances work (migration 0076, `pool` column on `workforce_model_budget`):

- Every receipt records which allowance paid for it: `assistant` (the reactive Assistant and the Front Desk assistant), `team` (Agent Teams runs) or `smart_task` (Smart Task setup). One allowance running out never stops another, and one business's spend never counts against another's.
- The month is the UTC calendar month, read from the database clock after the business's budget lock, like the day in PR 1077. A request that waits on the lock across midnight on the last day of a month is checked and recorded in the new month. The Front Desk Free meter uses its own Australia/Melbourne month (docs/FRONT_DESK_FREE_AI_BUDGET.md); the two are separate budgets.
- Smart Task setup keeps its own daily allowance from `SMART_TASK_SETUP_MAX_COMPANY_DAY_TOKENS` and `SMART_TASK_SETUP_MAX_COMPANY_DAY_MICROS`.
- Receipts written before 0076 are kept: runs named `smart-task-setup:*` become `smart_task`, the rest `assistant`. The down migration refuses while any Agent Teams receipt exists, so no team spend is relabelled.

Reading these settings grants no entitlement and starts nothing. Which businesses may use AI is an owner decision wired at startup separately.

### Which businesses may use AI

Current policy #1089: all hosted AI requires paid admission, including Assistant, Team, Smart Task AI and FAQ inference. Local deterministic operations remain independent. The recognized identifiers are in server/workforce/runtime/ai-feature-access.ts:

- Paid plan only: `assistant`, `agent_team`, and `workforce_run` (the shared runtime that serves both).
- Also paid only: `smart_task_step` (a Smart Task's narrow AI step to classify, extract, summarise or draft, only when its deterministic checks could not decide, capped per step by MAX_AI_TOKENS in server/workforce/smart-tasks/validate.ts; #613 "Low-token architecture"), `smart_task_setup` (the AI free-text addition in Smart Task outcome settings, #732) and `front_desk_faq` (Front Desk Free answers, which also stay under their own monthly meter, docs/FRONT_DESK_FREE_AI_BUDGET.md). Smart Tasks' deterministic steps make no model call at all.

No hosted AI feature is included in Free. An unknown feature means no.

A business has a paid plan when one of its owners (an active account that is not deleted) holds a subscription that is active and not past its period end, on a plan that is active, is not named free, and has a monthly or yearly price above zero. Subscriptions must explicitly bind to the requested business and its owner; unbound or cross-company subscriptions are denied. A missing plan, an unreadable price or a database error means no AI.

Server start builds the model draft settings from the settings above plus WORKFORCE_OPENAI_API_KEY (server/workforce/runtime/model-draft-config.ts) and asks for `workforce_run` through the feature access check as the authorize step, so this runtime is paid plan only. It is asked again on every model call, so a plan that lapses stops AI at the next call. The startup log says either "AI model settings found: Assistant and Agent Teams AI is for paid-plan businesses only" or which setting is missing, never a value. The process-wide runtime resolves company and actor from authenticated requests, checks current paid entitlement before run creation and throughout inference, and binds run UUIDs to durable audit and priced receipts. Team drafts additionally require a current owner/admin and exactly one active matching persisted coordinator.


Fixed HTTPS endpoint, no redirects, no tool definitions, no raw provider error returned. The adapter sets store=false, which does not itself guarantee zero provider retention. Review provider data terms and tenant consent before staging.

## Integration contract

- Obtain company and run from authenticated, authorized runtime records, never model output or client tenant fields. Load context within that scope. Supply a real company-aware redactor. The adapter checks scope syntax, not membership.
- Implement ModelBudgetPort using the durable, atomic company/run budget authority and an owner-approved price table for the configured model. Before each attempt reserve input allowance and max output, including spend; reject unknown price/configuration. The byte-based input allowance is intentionally conservative but not a verified tokenizer upper bound. Enforce the actual model/token policy; fail closed on usage overflow. Persist a server-assigned UUID `callId` for each logical model turn before dispatch. Pass it in `ModelRequest`; all bounded 429 retries retain that identity and increment `attempt`. Atomically enforce uniqueness on `(companyId, runId, callId, attempt)`, including settled attempts; never return another reservation handle for an existing key. A new logical turn needs a new UUID, not a replay of an ambiguous call. Reconcile persisted reservations after process failure; do not retry uncertain transport outcomes. The adapter does not send internal identities to the provider. Null usage means unknown billed usage, never zero: retain worst-case reservation until reconciliation.
- Settle actual known usage and release only unused reservation. Avoid double charging in recordTokens when integrating with the run engine. If settlement fails, deny result delivery and keep reservation for recovery.
- Only HTTP 429 can retry, at most once, with a fresh budget reservation; ambiguous network/timeout/5xx failures do not retry. Provider outputs are untrusted text, never tool calls or approvals. Redact/validate output before exposure or logging.
- Compose, health and authorized run execution are wired to the durable budget. Verify the deployed candidate independently; missing configuration or outage must leave deterministic reads usable. Test isolated staging with an owner-configured key, two-company denial, exhaustion and outage before claiming MVP AI readiness.

## Verification

Run `node --experimental-transform-types --test tests/workforce/model-provider.test.mjs tests/workforce/model-draft-config.test.mjs tests/workforce/compose-model-draft.test.mjs`. The disposable PostgreSQL suite mounts the actual Assistant route and persists run/audit/price receipts (`tests/postgres/tenant-postgres-workforce-model-provider.test.mjs`); use the disposable-only CI setup. Transport is synthetic; no production key is needed. See [staging acceptance](MVP_STAGING_ACCEPTANCE.md) for configured-provider and browser evidence.


## Commercial ledger foundation (draft, not mounted)
The same priced ledger now accepts an explicit commercial funding policy with workload attribution, funding mode, price currency and price revision. Managed reservations use the company lock and aggregate all managed AUD pools over the UTC month (A$20 Assistant, A$50 Team). BYOK reservations do not check a plan monthly token or provider-spend limit, and do not consume the managed allowance. Bounded per-run work still applies. Unknown current-month legacy receipts block managed admission until reconciled; no implicit USD/AUD conversion or relabelling. Existing legacy policy remains for pre-commercial callers/tests and must not be used for activated subscriptions. Wire verified live grant, provider price/FX revision, credential selection, customer budget preference and all hosted callers before activation; this is not proof of end-to-end enforcement.
