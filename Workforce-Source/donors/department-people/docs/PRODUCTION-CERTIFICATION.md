# Production certification

Pass 5 release gates require cumulative tests, PHP/JSON syntax, package integrity, tenant-boundary scans, private-document controls, governed mutation fail-closed behavior, outbox idempotency/privacy checks, and fresh-extracted ZIP equality. Live host install/migrate/boot/navigation/runtime/upgrade/uninstall certification must be recorded separately and must never be inferred from package-only verification.
