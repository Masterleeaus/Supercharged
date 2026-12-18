# Coordinated Pass 2 — AI Chat Pro Runtime Identity Foundation

PLAN_ID: `6bb234ac-d390-4a3f-8be2-666f5dec8a81`

AI Chat Pro v3.9 now binds connectors and authenticated chat sessions to canonical `company_id`. A sidecar runtime-context table stores the shared Workforce/Agent Runtime identity envelope without modifying the host application's chat tables. Existing chats are backfilled from `users.company_id`, new chats are bound by an observer, and connector policies require both actor and company identity to match.

This pass is identity/isolation foundation only. Direct consequential connector/tool interception remains deferred to the governed-tool passes.
