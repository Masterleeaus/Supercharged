# Field Service Workforce settings control-plane reuse

Pinned source: Masterleeaus/Titan-Zero-Field-Service-Workforce @ e74cfa4523de1fc33fa7c7b867cc90accecc2923, packages/settings/control-plane (tree 0e6d064e2af89c4adfdc69ee87792567624bc38e).

All 49 files are preserved verbatim in source/ (218,469 bytes). This is a bulk dependency-complete transfer, **not 49 active product features**. Keep the exact-source directory immutable; adapt in native wrappers.

- Mounted: native-controls-explanation.mjs consumes settings-resolution (and scope) and approval-policy-settings for read-only provenance and protected-action explanations under the existing authenticated company-controls GET route. UI renders saved/default provenance. No writes or grants.
- Test exercised: settings-change-ledger redaction, workforce-global-defaults and mission-team-settings proposal-only invariants. Not mounted for settings writes or staffing.
- Remaining projectors, registry and contracts: candidate source for subsequent native integration; not runtime policy or commercial defaults.
- Browser settings storage adapter, AI language/action bridge and original index: retained for provenance, explicitly **not imported by native runtime**. No new browser storage, settings action executor or authority system.
- Native PostgreSQL, company policies, owner approvals, entitlement, budgets and governance remain canonical. Donor default values do not override them. Source-only tests are not deployment or release acceptance.
