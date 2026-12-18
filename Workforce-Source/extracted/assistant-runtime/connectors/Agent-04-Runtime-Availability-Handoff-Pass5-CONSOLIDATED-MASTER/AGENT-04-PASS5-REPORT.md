# Agent 04 — Pass 5: Runtime availability, provenance & cross-extension handoff hardening

## Scope
This pass continues the canonical Titan AI Workforce migration for the AI runtime/model-orchestration batch. It preserves Workforce as the employee/role/team authority while making subordinate runtime availability deterministic and machine-readable.

## Active installable identities
- `titan-ai` 1.5.3
- `titan-ai-core` 0.5.0
- `titan-model-council` 1.0.0-rc.1
- `titan-prime` 0.4.0

Titan AI 1.5.2 remains superseded compatibility history and is not co-installable with 1.5.3.

## Changes
- Standardized Workforce-facing availability states across all active runtimes: `available`, `degraded`, `unavailable`, `missing_provider`, `blocked`, `policy_disabled`.
- Preserved legacy health/status fields for backwards compatibility while adding canonical `workforce_state` surfaces.
- Titan AI diagnostics now reports the correct active version `1.5.3` (was stale `1.5.0`) and publishes provider/model provenance without inventing an unknown provider version.
- Titan AI Core health now publishes canonical Workforce availability while retaining its existing HEALTHY/DEGRADED status.
- Titan Model Council health now distinguishes missing provider, policy-disabled, unavailable and degraded states.
- Titan Prime engine availability now maps fail-closed bridge results into canonical Workforce states.
- Titan Prime config now uses canonical `company_id` as `tenant_key`; `tenant_company_id` is retained only as explicit `legacy_tenant_key` compatibility.
- Added `runtime-topology.json` to every active extension and `runtime_contract` metadata to every Workforce integration manifest.
- Cross-extension topology verifies unique active identities, no required dependency cycle, pinned execution expectations and canonical company boundary.

## Verification
- Blueprint v4.2.1 production gate with warnings-as-errors: PASS 4/4 active identities.
- Architecture/package/MySQL/migration-stability checks embedded in production gate: PASS 4/4.
- PHP lint: PASS 696/696 files.
- JSON parse: PASS 41/41 files.
- Standalone/smoke/direct contract runners: PASS 74/74.
- Batch runtime topology verifier: PASS.
- Final ZIP CRC, integrity maps and re-extracted production gates are verified after packaging.
