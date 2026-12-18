# Agent 02 — Pass 4 Canonical Company Tenancy & Integrity Repair

## Scope

Continues Agent 02 across Financial Engine, Ledger, Connect, Command Bus and Interaction Engine. Pass 4 focused on the remaining real cross-platform inconsistency: Command Bus still used legacy `tenant_company_id` as its active runtime tenancy key while Workforce and the other Agent 02 extensions use canonical `company_id`.

## Changed extensions

### Titan Command Bus — 0.2.0-alpha.7

- Canonical runtime tenancy is now `company_id`.
- `CommandContext` exposes canonical `companyId`; the historical `tenantCompanyId` property remains a deprecated source-compatibility alias.
- Trusted audit context emits only `company_id`.
- Receipt and Signal envelopes require/emit canonical `company_id`; `tenant_company_id` remains only an explicitly documented v1 compatibility alias.
- Runtime receipt/idempotency/lifecycle queries use `company_id`.
- Runtime writes dual-write `company_id` plus the legacy compatibility column during migration convergence.
- Added non-destructive migration `2026_08_22_000008_canonicalize_command_bus_company_tenancy.php` to add/backfill canonical columns and canonical unique indexes.
- Manifest/config tenancy keys now advertise `company_id`; legacy key is isolated under compatibility metadata.
- Added executable `CanonicalCompanyTenancyTest.php`.
- Blueprint architecture scan: critical=0 warnings=0.
- MySQL strict migration scan: PASS.
- Migration stability scan: PASS.
- Standalone suite: 11/11 PASS.

### Titan Ledger — 1.20.0-rc.5 integrity repair

Fresh extraction exposed a Pass 3 packaging defect: `docs/PASS3-RUNTIME-ARCHITECTURE-HARDENING.md` existed in the ZIP but was absent from both exact integrity inventories. Both inventories were refreshed without changing Ledger runtime behavior.

- Exact integrity: 285 files PASS.
- Full chained Step 5 verification: PASS.
- 50 command definitions PASS.
- 50 financial event mappings PASS.
- 63 production triggers PASS.
- MySQL strict migration scan: PASS.
- Migration stability scan: PASS.

## Unchanged extensions reverified

- Titan Connect v0.10.6 Pass 3 — package verification PASS; company-boundary verification PASS; architecture scan critical=0 warnings=0.
- Titan Financial Engine v0.4.0 Pass 3 — standalone suite 45/45 PASS; architecture scan critical=0 warnings=0.
- Titan Interaction Engine v10.3.2 Pass 3 — full verifier PASS including TypeScript 8/8; architecture scanner retains one verifier-process critical in `bin/verify.php`, not runtime business code.

## Fresh-extraction batch verification

- PHP syntax: 1,080/1,080 PASS.
- JSON parse: 146/146 PASS.
- Blueprint package secret/filesystem scan: 5/5 PASS.
- Command Bus standalone tests: 11/11 PASS.
- Ledger full Step 5 chain: PASS from freshly extracted final ZIP.
- Financial Engine standalone suite: 45/45 PASS on unchanged final ZIP.
- Connect package + company-boundary verification: PASS on unchanged final ZIP.
- Interaction Engine full verifier: PASS on unchanged final ZIP, including TypeScript 8/8.

## Architecture scanner status

- Command Bus: critical=0 warnings=0 info=1.
- Connect: critical=0 warnings=0 info=14.
- Financial Engine: critical=0 warnings=0 info=1.
- Interaction Engine: critical=1 warnings=0 info=6; sole critical is verifier process isolation.
- Ledger: critical=20 warnings=2 info=27; all 20 criticals are verifier `passthru` process isolation and both warnings are frozen migration `get()` materialization paths.

The Blueprint v4.2.1 architecture scanner currently reports that shell execution requires an explicit security exception but does not implement an exception-file mechanism. Pass 4 therefore does not disguise verifier subprocess calls behind alternate execution primitives.

## Authority and tenancy invariants

- `company_id` is the canonical Workforce and Command Bus company boundary.
- Installed capability never implies authority.
- Command Bus remains the governed side-effect execution boundary.
- Risk, Assurance, Autonomy and approval checks remain fail-closed.
- Compatibility aliases do not become a new authority source.
