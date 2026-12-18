# Pass 1 Verification — Foundation, Canonical Worker & Tenant Authority

Pass 1 establishes the Blueprint v4 Step 10 / Installer 1.7.8 shell, tenant-scoped People worker identity, organisation and effective-dated employment foundations, explicit HRCore import boundaries, host-compatible navigation/authorization, and extension-owned Workforce Manifest 2.0 definitions.

## TDD evidence

The initial RED runs are retained outside the release package in the implementation handoff evidence directory. They recorded missing shell/context/domain/import/navigation/Workforce files before implementation. A later focused RED regression also rejected raw-DB worker identity resolution before the adapter was moved to the tenant-scoped People `Worker` model.

## Acceptance evidence before release packaging

- 10/10 executable Pass 1 test files pass.
- Workforce Manifest 2.0 validates against the authoritative Blueprint schema.
- Manifest 2.2 canonical validation passes when staged under the required physical `TitanPeople` folder.
- PHP lint passes for all shipped PHP files.
- JSON parse passes for all shipped JSON files.
- MySQL strict-mode migration scan passes.
- Package secret/filesystem scan passes.
- Architecture scan has 0 critical findings. Four reviewed raw-DB warnings remain only in the documented MagicAI `menus` compatibility fallback required by Blueprint Step 10; People domain persistence uses scoped models/ports.
- No People migration mutates host `users` or creates attendance, shift, expense, attendance-log/break/regularization, or payroll bank-account ownership.

## Host certification ladder

Pass 1 is statically package-verified only. A live MagicAI/Titan host is not mounted in this handoff environment, so INSTALLER, MIGRATION, BOOT, NAVIGATION, AUTHORIZATION, RUNTIME, UPGRADE and UNINSTALL certification remain `NOT_RUN`, not inferred.
