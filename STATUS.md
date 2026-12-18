# Titan Zero release status

This document defines the current readiness checks rather than retaining dated progress snapshots. Source presence is not a release claim.

## Current source map

The main repository tree contains the React/Vite client, TypeScript/Express server, business and booking modules, native auth, workforce and Smart Task code, intelligence, integrations, shared schema, migrations, tests and build/release scripts. The tree inspected for this documentation revision contains migrations through numbered 0073. Their presence alone does not prove registry parity, database application or deployment.

## Release verification

| Area | Required evidence |
| --- | --- |
| Authentication and tenancy | Register/login/recovery, membership, permissions and two-company negative tests |
| Business journey | Real mounted UI/API flow from customer to booking, quote, job, assignment, completion, invoice and payment status |
| AI | Shared runtime budgets, deterministic zero-call paths, real bounded fallback, Assistant, three launch teams and four Smart Tasks |
| Onboarding/settings | 2–3-screen provisioned company and editable outcome settings, outage/unsupported-action behavior |
| WordPress | Standalone Free booking, signed pairing, correct tenant, replay denial and connected flow |
| Database and delivery | Fresh/upgrade migrations, rollback/recovery, CI on exact head, staged domain and provider verification |

The authoritative release decision is [#473](https://github.com/Masterleeaus/Titan-Zero/issues/473). Use [#615](https://github.com/Masterleeaus/Titan-Zero/issues/615) for current owners and [MVP scope](docs/MVP_SCOPE.md) for acceptance. This documentation revision does not certify current CI, staging, production, credentials or actual migration state.
