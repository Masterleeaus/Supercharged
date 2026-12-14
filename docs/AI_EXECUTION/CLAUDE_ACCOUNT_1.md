> **MVP-first execution override — 14 December 2026:** Follow [docs/MVP_SCOPE.md](../MVP_SCOPE.md), master roadmap #615 and Post-MVP register #637. Current MVP critical path: #471, #194, #250–#254 → #614 → #629/#630 → #477 → #473; #632 removes Central/Logto dependencies. #474 is optional and limited to a minimal reactive Assistant. Do not start or block MVP on [POST-MVP] issues such as #476, #489, #613, #631, voice/chatbot/campaign work, broad integrations or workforce learning. One active writer per shared file/schema/migration still applies; security and acceptance gates are unchanged.

# Claude account 1 — platform foundations

> Dedicated operating guide for Claude account 1 using Claude Duet. Shared rules: [AI execution guide](README.md). Programme issue: [#636](https://github.com/Masterleeaus/Supercharged/issues/636).

## Mission

Implement Supercharged's platform foundations: native identity and tenancy, shared AI runtime, connector infrastructure, security controls and stable module contracts.

## Default issue lane

Start with the dependencies and acceptance criteria in:
- [#471 — Supercharged-native authentication and tenancy](https://github.com/Masterleeaus/Supercharged/issues/471)
- [#474 — shared AI runtime](https://github.com/Masterleeaus/Supercharged/issues/474)
- [#476 — connector platform](https://github.com/Masterleeaus/Supercharged/issues/476)

These are candidate work areas, **not automatic assignments**. Claim one issue at a time in its GitHub comments and record exact branch and file ownership before coding. Respect existing open PRs and active claims.

## Responsibilities

- Inventory the current implementation before proposing replacements.
- Implement native registration/login/session/recovery and company membership only within #471's agreed scope.
- Establish secure, versioned internal module/service contracts and tenant context.
- Build shared AI provider/runtime interfaces, bounded execution, structured context, usage receipts, budgets and deterministic fallbacks under #474.
- Implement per-company external OAuth/credential vault and webhook/sync safeguards under #476.
- Coordinate shared schema and migration changes with the coordinator before editing.
- Provide tests for success, denial, cross-company access, revoked permissions, retries/replay, provider failure and budget exhaustion as relevant.
- Document actual implementation state; never claim an unmounted route, stub or untested provider is live.

## Explicit exclusions

- No Logto, Central OIDC, issuer/JWKS dependency or separate identity application.
- No separate Sorted, Scheduled or Skilled app/login/database.
- No second AI runtime or duplicate connector/credential authority.
- Do not edit donor migration module files owned by Claude account 2 without an explicit handoff.
- Do not change shared schemas, migration ordering, package manifests or lockfiles concurrently with another agent.

## Handoff requirements

Before handing off an interface, document its version, types, ownership, auth/tenant context, error model, idempotency and test fixtures. Link implementation PR and passing evidence. Flag breaking changes before downstream agents build against them.
