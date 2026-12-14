# Front Desk Free AI spending cap

Front Desk issue #542. Every hosted AI call that a Front Desk site makes on the Free plan goes through one
meter in Supercharged. It cannot let a site, a company or the whole service spend more than its monthly cap,
however many requests arrive at once.

## What it does

- **One meter for every route.** `faq.answer` and `faq.embed_query` (the two built features) are reserved,
  called and settled through `createFreeAiMeter` (`server/infrastructure/front-desk/free-ai-budget.ts`).
  A feature without a model contract never reaches a model. A new feature has to go through the meter to call one.
- **Reserve before the call.** Each call reserves an upper bound of its cost first: input counted as UTF-8 bytes
  (a token is never shorter than one byte) plus 32 tokens of chat overhead, and output as the request's
  `max_tokens` (300). The reservation is checked against the site, company and global caps in one database
  transaction that locks the three ledger rows in a fixed order. Two calls can never both take the last room.
- **Settle after.** Reported usage is charged at the price the call was reserved at, and the rest of the
  reservation is released. No usage reported, a timeout, a 5xx or a broken answer: the whole reservation is
  charged (`settled_uncertain`), because the provider may have billed it. A 429 or other 4xx: released.
- **Durable receipts.** One row per attempt in `tzfd_ai_usage_receipts`, keyed `site:nonce:attempt`, so a
  replayed request is never charged twice. Each holds site, company, connection, feature, provider, model and
  model version, price version, prices, FX rate, reservation, actual cost, tokens and outcome. No question or
  answer text is stored.
- **Crash recovery.** Reservations still open after 10 minutes are settled at their estimate by a sweep that
  runs at most once a minute during normal traffic, or on demand with `reconcile`.
- **Money.** Integer micro-AUD (A$0.000001) everywhere; prices in nano-USD per token; FX in parts per million.
  Every conversion rounds up.
- **Month.** Calendar month in Australia/Melbourne.
- **Tenant.** Site, company and connection come from the stored connection row, never from the request body.
  A site re-paired to another company in the same month keeps its row and is refused for the rest of the month.
  A revoked connection is refused inside the reservation transaction.

## Caps (decisions, 13 Dec 2026)

| Setting | Default | Variable |
|---|---|---|
| Kill switch | on | `TZFD_FREE_AI_ENABLED` (`0` or `false` off; anything unexpected is off) |
| Per site per month | A$0.30 (never above A$1.00) | `TZFD_FREE_AI_SITE_CAP_AUD` |
| Per company per month | A$1.00 | `TZFD_FREE_AI_COMPANY_CAP_AUD` |
| Whole service per month | A$25.00 | `TZFD_FREE_AI_GLOBAL_CAP_AUD` |
| Requests per site per month | 1,500 | `TZFD_FREE_AI_SITE_REQUESTS` |
| USD to AUD | 1.60 (0.5 to 5) | `TZFD_AI_USD_AUD` |
| Attempts per request | 1 (max 2; each reserved and charged) | `TZFD_AI_MAX_ATTEMPTS` |
| Stale reservation | 10 minutes | `TZFD_AI_STALE_RESERVATION_MS` |
| Price table | built in, version `openai-2026-12-13` | `TZFD_AI_PRICES_JSON` |

Built-in prices, read from OpenAI's published price list on 13 Dec 2026: gpt-4o-mini US$0.15 input and
US$0.60 output per million tokens; text-embedding-3-small US$0.02. A model with no price is never called.
A price override looks like:

```json
{"version": "openai-2027-01-01", "models": {"gpt-4o-mini": {"provider": "openai", "inputNanoUsd": 150, "outputNanoUsd": 600}}}
```

A bad value never stops the server: it falls back to the default and logs a warning.

At these prices a full Front Desk answer reserves under A$0.01, so A$0.30 is roughly 500 to 1,500 answers.

## What the site sees

At a cap the endpoint answers a signed `allowance_exhausted` with `data.reason` set to `paused`, `site_cap`,
`company_cap`, `service_cap` or `site_requests`. The plugin then uses its local answers. A provider failure is
a signed `service_error`.

## Operating it

```
node --experimental-transform-types scripts/tzfd-free-ai.mjs status
node --experimental-transform-types scripts/tzfd-free-ai.mjs pause        # stops every Free AI call at once
node --experimental-transform-types scripts/tzfd-free-ai.mjs resume
node --experimental-transform-types scripts/tzfd-free-ai.mjs reconcile
node --experimental-transform-types scripts/tzfd-free-ai.mjs report costs.json 2026-12
```

Either the variable or the database pause being off stops Free AI.

Admins can read their company's month with `GET /api/front-desk/ai-usage`.

## All-in cost per site

`report` adds the metered model spend to the measured bills you give it and divides by the active sites
(sites with at least one request this month, unless `activeSites` is given). The target is A$0.50 per site per
month, the hard ceiling A$1.00. It also shows the same month at half, double and five times the sites.

```json
{
  "infrastructureAud": {"compute": "20.00", "database": "10.00", "storage": "1.00", "logging": "2.00", "bandwidth": "0.50", "support": "0"},
  "variableAud": {"payment_fx": "0.40"},
  "providerInvoiceAud": "2.95"
}
```

Use measured bills, not estimates. `providerInvoiceAud` is shown next to the metered spend so the two can be
compared each month.

## Database

Migration `0038_tzfd_free_ai_budget.sql` (reversal `.down.sql`) adds `tzfd_ai_budget_ledger`,
`tzfd_ai_usage_receipts` and `tzfd_ai_controls`. The AI endpoint runs as the owning role, like the rest of the
pre-tenant Front Desk calls. `desk_app` can only read its own company's ledger rows; receipts and the kill
switch are owner only.

Tests: `tests/infrastructure/front-desk-free-ai-budget.test.mjs` (in-memory, every case) and
`tests/postgres/tzfd-free-ai-budget-postgres.test.mjs` (real PostgreSQL in CI, concurrent load).

## Not covered yet

- Paid plans. Supercharged does not yet read the Central plan level, so every Front Desk hosted call is metered
  as Free. Paid plans need the Central entitlement check first.
- Sites paired only through Central. Supercharged checks the signature with its own stored site secret, so a
  site paired with Central and not Supercharged is refused.
- A real pilot: provider invoices compared with the receipts, and measured infrastructure bills for the report.
