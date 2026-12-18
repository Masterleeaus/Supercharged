# Agent 05 Production Orchestration Operations v1.6

Upgrades all five extensions with production operations over the persistent Workforce handoff outbox: batch dispatch, operational exponential retry backoff, expired-lease recovery, company-scoped dead-letter inspection/redrive, stalled-work telemetry, retention pruning, and container binding for the operations service. Canonical tenancy remains `company_id`; provider outages remain fail-closed; retries/failover do not increase authority.
