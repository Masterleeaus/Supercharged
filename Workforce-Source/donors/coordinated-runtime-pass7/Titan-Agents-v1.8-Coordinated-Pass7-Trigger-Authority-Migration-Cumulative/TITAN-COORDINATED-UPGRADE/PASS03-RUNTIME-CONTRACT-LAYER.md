# Coordinated Pass 3 — Titan Agent Runtime Contract Layer

PLAN_ID: `6bb234ac-d390-4a3f-8be2-666f5dec8a81`

AI Agent v1.4 is protocol-ready for conversion into Titan Agent Runtime. It now carries the shared `titan.agent-runtime/1` request/response/tool-proposal/failure contract and publishes a non-authoritative runtime-donor descriptor. The existing WorkflowEngine/action runtime is intentionally not rebound yet; that extraction is coordinated Pass 4.

Every Workforce runtime request requires canonical `company_id`, `workforce_member_id` and `workforce_task_id`. Runtime tool proposals always require governance and never claim execution.
