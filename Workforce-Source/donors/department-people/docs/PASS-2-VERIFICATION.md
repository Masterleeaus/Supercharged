# Pass 2 Verification — Employment Lifecycle, Organisation, Documents & Leave Ledger

Pass 2 adds governed employment transitions, private People profile/document foundations, append-only leave accounting, tenant-scoped holidays and the People Command Bus/governance execution boundary while preserving Pass 1 tenancy and domain ownership.

## TDD evidence

Focused RED runs were observed before implementation for lifecycle command/concurrency behavior, private document security, leave ledger reconciliation/self-approval, holiday tenant/privacy filtering, governed mutation fail-closed behavior, Pass 2 persistence/contracts, production wiring, timezone-aware accrual dates and the tenant mass-assignment regression.

## Pre-package acceptance evidence

- Cumulative executable suite: 18/18 test files PASS before release sealing.
- Canonical Manifest 2.2 validates in production/canonical/check-files mode after replacing the initial shorthand capability metadata with full Blueprint capability contracts.
- Blueprint architecture scan: 0 critical; four reviewed warnings remain only in the Step 10 host `menus` DB compatibility fallback inherited from Pass 1.
- MySQL strict-mode migration scan PASS.
- Package secret/filesystem scan PASS.
- No People migration creates attendance, shift, expense, attendance-log/break/regularization or payroll bank-account ownership.
- `tenant_company_id` is absent from model mass-assignment allowlists.
- Private document policy adversarial cases include traversal, disallowed MIME, oversize, cross-tenant access and byte/content-type mismatch.
- Leave accrual is idempotent and effective dates are normalized in the tenant timezone.

## Host certification ladder

This package is statically package-verified only. A live MagicAI/Titan host is not mounted in this environment, so INSTALLER, MIGRATION, BOOT, NAVIGATION, AUTHORIZATION, RUNTIME, UPGRADE and UNINSTALL remain `NOT_RUN` until executed on the exact host.
