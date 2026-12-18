# Titan Zero internal workspace modes

The public application is `titanzero.pro`. Workforce, communications, inbox and campaigns are internal module surfaces, not independent products or domains. The current host resolver (`session-mode.ts`) still has compatibility defaults for `app.superchargedat.work`, `superchargedat.work`, `app.syncedat.work` and `syncedat.work`. These are observed code identifiers, not approved public hosts. Verify canonical host configuration, route mounting and existing clients before changing defaults; fail closed on unknown hosts. Preserve shared auth, tenancy, permissions and approvals across modules.

See [workspace architecture](../../../docs/UNIFIED_WORKSPACE_ARCHITECTURE.md), [mode guide](../../../docs/modes/README.md) and [host trust boundary](../../../docs/security/HOST_TRUST_BOUNDARY.md). Verify the actual current tests and mounts; previous test counts do not establish readiness.
