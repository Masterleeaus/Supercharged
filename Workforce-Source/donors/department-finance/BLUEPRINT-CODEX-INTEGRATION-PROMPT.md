# Titan Extension Blueprint v4.2.0 — implementation prompt

You are integrating, upgrading or generating a production-grade Titan/MagicAI extension against a verified MagicAI host.

Use **Titan Extension Blueprint v4.2.0 — Installer 1.7.8 + Signal Governance Canonical Standard**. Verify target-host APIs before editing; never invent host contracts.

## Before implementation

1. classify the extension by exactly one canonical primary profile plus modifiers/overlays;
2. identify canonical domain/engine ownership and forbidden ownership;
3. inspect the exact Installer 1.7.8 lifecycle and host provider discovery;
4. inspect MagicAI authorization, tenant, menu, queue, scheduler, storage and database behavior;
5. identify owned data, routes, migrations, capabilities, jobs, schedules, Signal events/subscriptions and external providers;
6. map trusted service identity separately from initiating actor and tenant;
7. map causal context, idempotency, queue delivery/lease behavior and failure recovery;
8. define health scopes, SLOs, retention/archive/query continuity and DR;
9. for AI/Workforce systems map Command Bus, Risk, Assurance, Autonomy, Signal, Rewind, Wisdom, Knowledge Authority and Shield boundaries;
10. for predictive systems define feature/model provenance, calibration, uncertainty, drift, lifecycle and outcome feedback.

## Package identity

Maintain two distinct manifests:

- `extension.json` — Installer 1.7.8 `titan-extension-v1` contract;
- `extension.manifest.json` — canonical Blueprint Manifest v2.2.

The ZIP root is flat. Package integrity is generated after contents are frozen and covers every regular archive file except root `extension.json`.

## Hard architecture rules

- intelligence is not authority;
- predictions and Signal observations are not business truth;
- Titan Autonomy alone owns earned/effective authority;
- degraded conditions may contract authority, never silently increase it;
- offline operation never increases authority;
- state-writing AI/Workforce capabilities use Titan Command Bus and execution receipts;
- canonical engine ownership is registry-enforced;
- Workforce role definitions remain extension-owned while AI Workforce owns graph/task runtime;
- historical migrations are frozen/self-contained and cannot depend on mutable runtime-domain classes;
- control-plane definitions are immutable/versioned and runtime projections/quarantine are separate;
- cross-extension contributions are typed and authority-neutral.

## Signal-aware baseline

Declare every production event emitted and consumed. Event declarations include owner, version, real schema, emitter capability and trusted service identity. Consumers declare accepted versions, queue, at-least-once delivery, retry/timeout, lease, DLQ/redrive and prefix policy.

Consequential operations propagate:

- `trace_id`
- `correlation_id`
- `causation_id`
- `root_causation_id`

## Concurrency and lifecycle

Consequential capabilities declare precise idempotency scope, key owner, TTL, duplicate semantics and collision behavior. Async mutable projections use CAS/lease claims with expiry, worker identity, generation and stale-worker protection.

Data-owning extensions declare retention, legal hold, redaction, pruning and one of: not archived, archivable, or archivable-and-queryable. Destructive pruning requires preview, candidate-set hash, confirmation, atomic claim, archive verification and audit evidence.

## Health and certification

Separate liveness, readiness, operational health and historical incidents. Multi-tenant engines expose platform, tenant and source/component scopes where appropriate.

Do not conflate:

- `package_verified`
- `host_certified`
- `production_signed`

A local fixture cannot set `host_certified=true`.

## Release workflow

Build and verify a release candidate:

```text
source gates → SBOM → provenance → per-file hashes → freeze package
→ Installer integrity → ZIP verification → package SHA-256
→ detached RSA-SHA256 RC signature → verify
```

Then run exact-host certification against **that same package SHA-256**. Promote the exact package to production with `tools/promote_release.py`; do not rebuild the certified ZIP.

## Definition of done

At minimum prove:

```bash
python3 tools/validate_manifest.py <extension> --check-files --production --canonical
python3 tools/scan_package.py <extension>
python3 tools/architecture_scan.py <extension> --warnings-as-errors
python3 tools/scan_mysql_migrations.py <extension>
python3 tools/scan_migration_stability.py <extension>
```

Then package the RC, verify checksum/signature, run host certification on the actual host, and produce production promotion evidence. Report exact files changed, ownership/capability/contribution contracts, migrations, tenant/security behavior, Signal integration, tests, release artifacts and unresolved risks.
