# Coordinated Pass 2 — Titan Agent Runtime Identity Foundation

PLAN_ID: `6bb234ac-d390-4a3f-8be2-666f5dec8a81`

AI Agent v1.3 is now the canonical Titan Agent Runtime donor foundation. `company_id` is added to runtime configuration and Workforce/trace lineage is added to conversations, messages and workflow runs. Authenticated model queries are company-scoped automatically and writes inherit explicit RuntimeIdentity context, falling back only to the authenticated actor's authoritative `company_id`.

Legacy rows are backfilled only from `users.company_id` or an already company-bound parent row. Unknown rows remain unbound instead of receiving guessed authority.

This pass does not yet remove WorkflowEngine scheduling, triggers or consequential action authority; those seams remain explicitly deferred to later coordinated passes.
