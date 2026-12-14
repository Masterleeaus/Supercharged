# Claude account 1 — platform auth and tenant runtime

> Shared rules: [AI execution guide](README.md). Programme: [#636](https://github.com/Masterleeaus/Supercharged/issues/636).

## Live ownership roster

Read the [live agent roster #654](https://github.com/Masterleeaus/Supercharged/issues/654) and the owning issue/PR before claiming or editing work. Only a verified Running allocation before its listed Melbourne expiry reserves the named scope. Queued work does not reserve files. Check for an existing writer even after expiry or when a lane has no active row. Never overlap active claims on shared files, schemas, migrations, runner, journal, or contracts.

This roster is a read-only coordination reference for Claude, not a new reporting or assignment channel. Keep your existing platform claims and handoffs on the relevant GitHub issue/PR. Coordinate around an active ChatGPT file reservation through that issue before overlapping platform or migration work.

## Mission

Own MVP platform runtime foundations: native authentication, sessions, company membership resolution, tenant context/transactions, security middleware and stable internal contracts. Provide a timely company-context and transaction API handoff so ChatGPT can implement Sorted/Scheduled business modules. Independently review ChatGPT's business schema and migration work.

## Assigned issue lane

- [#471 — Supercharged-native authentication and tenancy](https://github.com/Masterleeaus/Supercharged/issues/471)
- [#194 — internal service authentication](https://github.com/Masterleeaus/Supercharged/issues/194)
- [#252 — withTenant() route/store enforcement](https://github.com/Masterleeaus/Supercharged/issues/252)

Support #250/#251/#253/#254 with architecture input, acceptance review and independent review. ChatGPT owns business-domain schema declarations and SQL migrations required for #629/#630.

## File ownership

Own auth/session middleware, company-scope resolution, tenant-context/transaction helpers and their focused tests. Publish stable signatures, required request context, failure semantics and transaction usage to ChatGPT.

Do **not** edit `shared/schema.ts`, `migrations/**` or schema/migration registry files during ChatGPT's #629/#630 implementation stream. Do not edit ChatGPT-owned business-domain routes/services. Package manifests and lockfiles require an explicit handoff.

## Responsibilities

- Inventory the existing native auth/session and company membership flow before changing it.
- Ensure company ID comes only from verified server-side identity/membership context, never request body/query/headers.
- Ensure tenant-bound database operations fail closed without valid company context.
- Implement the approved tenant transaction helper and document the exact safe route/store pattern.
- Provide success, denial, revoked-membership, cross-company, retry/replay and failure tests as relevant.
- Review ChatGPT's business schema and SQL migrations for tenant-safe foreign keys, RLS, grants, migration ordering, rollback and two-company isolation. Report findings independently; do not co-edit the same files.
- Do not build general connector infrastructure (#476) or advanced AI runtime during MVP.

## Explicit exclusions

- No Logto, Central OIDC, issuer/JWKS dependency or separate identity application.
- No separate Sorted, Scheduled or Skilled app/login/database.
- No second AI runtime or duplicate connector/credential authority.
- Do not edit Sorted/Scheduled donor repositories or ChatGPT-owned schema/migration/business-domain files without an explicit handoff.

## Handoff requirements

Document the company-context API, tenant transaction helper, role/grant assumptions, RLS expectations, error model and test fixtures. Link implementation PRs and exact passing evidence. Flag breaking changes before downstream routes are built.
