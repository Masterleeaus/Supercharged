# Coordinated Pass 7 — Trigger Authority Migration

Legacy Agent schedule, webhook and delayed-business triggers no longer start workflow execution. They emit `titan.agent-trigger/1` through Titan Signal. Titan AI Workforce creates the authoritative task and may invoke the old workflow only through `titan.agent-runtime.legacy-workflow/1` as a subordinate interaction recipe. Channel-message triggers remain lightweight and any consequential steps still stop at Workforce governance.
