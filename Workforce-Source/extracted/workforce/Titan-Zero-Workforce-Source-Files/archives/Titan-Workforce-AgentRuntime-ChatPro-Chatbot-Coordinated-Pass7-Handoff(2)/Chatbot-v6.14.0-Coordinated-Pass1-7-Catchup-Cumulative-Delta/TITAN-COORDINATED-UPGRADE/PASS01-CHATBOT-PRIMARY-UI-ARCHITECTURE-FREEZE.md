# Coordinated Pass 1 — Chatbot Primary UI Architecture Freeze

PLAN_ID: `6bb234ac-d390-4a3f-8be2-666f5dec8a81`

This Chatbot package is the primary day-to-day Titan UI through the hard product surfaces Titan Hub, Titan BOS and Titan Go.

Authority freeze:

- Chatbot owns presentation, conversations, voice/files/UI state, navigation, Inbox and surface context.
- Titan AI Workforce owns organisation, staff, tasks, RACI, delegation, schedules, handoffs and outcomes.
- Titan Agent Runtime owns reusable model/provider/persona/session/reasoning execution underneath Workforce members.
- AI Chat Pro is an advanced/secondary workspace.
- Chatbot does not gain consequential business execution authority from this catch-up delta.
- Existing native/TitanAI generation and direct tool paths remain legacy seams to be subordinated in later coordinated passes.

Surface routing target:

- Titan Hub → Customer Service Workforce
- Titan BOS → Workforce management hierarchy
- Titan Go → Operations / assigned Workforce context
