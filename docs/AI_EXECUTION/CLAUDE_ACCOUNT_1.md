## Authoritative product boundary — 14 December 2026

- **Only customer-facing business application:** Supercharged. Do not create or market separate Sorted, Scheduled, Skilled, Synced, Solo, Central, Agent Team or Smart Tasks applications, logins, subscriptions or deployment targets.
- **Public website:** https://titanzero.io for marketing, product information, documentation, pricing and support.
- **Application entry point:** https://titanzero.pro for Supercharged registration, login, account recovery and the authenticated workspace.
- **Donor repositories:** Sorted, Scheduled and Skilled are source/history only. Migrate only required capabilities into Supercharged modules; do not retain their app shells or competing data authorities.
- **Front Desk:** the single WordPress plugin and distribution channel. Free local booking remains independent; optional connected mode uses the secure, tenant-bound Supercharged contract.
- **Identity:** Supercharged owns native authentication, companies, memberships, roles, permissions, entitlements and audit. Central/Logto are not target dependencies.

This boundary is governed by the root [README](https://github.com/Masterleeaus/Supercharged/blob/main/README.md), [master roadmap #615](https://github.com/Masterleeaus/Supercharged/issues/615) and [MVP scope](https://github.com/Masterleeaus/Supercharged/blob/main/docs/MVP_SCOPE.md). If older text conflicts, treat it as historical and do not implement it.

---

> **MVP-first execution override — 14 December 2026:** Follow [docs/MVP_SCOPE.md](../MVP_SCOPE.md), master roadmap #615 and Post-MVP register #637. Current MVP critical path: #471, #194, #250–#254 → #614 → #629/#630 → #477 → #473; #632 removes Central/Logto dependencies. #474 is optional and limited to a minimal reactive Assistant. Do not start or block MVP on [POST-MVP] issues such as #476, #489, #613, #631, voice/chatbot/campaign work, broad integrations or workforce learning. One active writer per shared file/schema/migration still applies; security and acceptance gates are unchanged.

# Claude account 1 — platform foundations

> Dedicated operating guide for Claude account 1 using Claude Duet. Shared rules: [AI execution guide](README.md). Programme issue: [#636](https://github.com/Masterleeaus/Supercharged/issues/636).

## Mission

Implement MVP platform foundations: native identity and tenancy, security controls and stable module contracts. The minimal reactive Assistant is optional; general connector infrastructure is Post-MVP.

## Default issue lane

Start with the dependencies and acceptance criteria in:
- [#471 — Supercharged-native authentication and tenancy](https://github.com/Masterleeaus/Supercharged/issues/471)
- [#194 — internal service authentication](https://github.com/Masterleeaus/Supercharged/issues/194)
- [#250–#254 — schema, tenant boundary and migration foundation](https://github.com/Masterleeaus/Supercharged/issues/250)
- [#474 — optional minimal reactive Assistant](https://github.com/Masterleeaus/Supercharged/issues/474)

These are your assigned runtime work areas. Record exact branch and file ownership in issue comments before coding. Respect existing open PRs and active claims. Do not edit `shared/schema.ts` or `migrations/**` during the domain migration stream.

## Responsibilities

- Inventory the current implementation before proposing replacements.
- Implement native registration/login/session/recovery and company membership only within #471's agreed scope.
- Establish secure, versioned internal module/service contracts and tenant context.
- Only if non-blocking, deliver the minimal reactive Assistant slice under #474; advanced runtime capabilities are Post-MVP.
- Do not implement #476's general connector platform during MVP; it is explicitly Post-MVP (#637).
- Retain ownership of the platform/auth/tenant schema and migration files in #471/#194/#250–#254. Publish the agreed company/tenant interfaces and migration boundaries to ChatGPT before domain integration.\n- Review ChatGPT's target-domain PRs for platform contract, auth and tenant-isolation compatibility, but do not co-edit the same files unless an explicit handoff is recorded.
- Provide tests for success, denial, cross-company access, revoked permissions, retries/replay, provider failure and budget exhaustion as relevant.
- Document actual implementation state; never claim an unmounted route, stub or untested provider is live.

## Explicit exclusions

- No Logto, Central OIDC, issuer/JWKS dependency or separate identity application.
- No separate Sorted, Scheduled or Skilled app/login/database.
- No second AI runtime or duplicate connector/credential authority.
- Do not edit Sorted/Scheduled donor repositories or ChatGPT-owned target-domain, shared schema or SQL migration files without an explicit handoff.
- Do not edit shared schema declarations or SQL migrations during ChatGPT's #629/#630 work. Do not change package manifests or lockfiles without an explicit handoff.

## Handoff requirements

Before handing off an interface, document its version, types, ownership, auth/tenant context, error model, idempotency and test fixtures. Link implementation PR and passing evidence. Flag breaking changes before downstream agents build against them.
