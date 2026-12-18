# Pass 3 — Runtime Architecture Boundary Hardening

- Replaced static DB facade access in runtime/test certification paths with container-resolved database manager access.
- Preserved canonical `company_id` tenant boundaries and existing public namespaces/classes.
- Historical migrations remain unchanged.
- Blueprint architecture scanner runtime raw-DB criticals are eliminated for Financial Engine and Connect, and reduced to verifier-only process isolation for Interaction Engine.
- Ledger runtime remains free of raw-DB criticals; its remaining scanner criticals are verifier-only shell process isolation and two frozen migration warnings.
