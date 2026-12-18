# Coordinated Pass 4 — Chatbot Agent Runtime Discovery

PLAN_ID: `6bb234ac-d390-4a3f-8be2-666f5dec8a81`

Chatbot can now discover the extracted shared Titan Agent Runtime through `titan.agent-runtime.transport/1` and expose its availability in platform status.

This is intentionally discovery-only. Chatbot does not call runtime `execute`/`stream`; Titan AI Workforce remains the future invocation authority for Workforce-member reasoning. Existing Chatbot generation remains untouched until the dedicated primary-UI Workforce gateway and legacy-generation subordination passes.
