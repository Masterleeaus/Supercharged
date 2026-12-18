# Upgrade and rollback

Upgrades are forward-only and extension-owned. Back up People tables and private document storage before deployment. Do not roll database schema backward after new writes; application rollback must retain compatible expanded schema. Legacy HRCore import remains explicit and idempotent. Reuse original idempotency keys when retrying governed commands. Disable the extension before emergency application rollback if runtime compatibility is uncertain.
