# Coordinated Pass 2 — Chatbot Canonical Company + Runtime Identity

PLAN_ID: `6bb234ac-d390-4a3f-8be2-666f5dec8a81`

Chatbot already persisted `company_id` across Chatbots, conversations, histories, customers, channels and related tenant records. This catch-up delta adds the exact shared 16-field Titan runtime identity envelope without inventing another tenant key.

Important: Chatbot is a surface. `workforce_member_id`, `workforce_task_id` and `runtime_profile_id` remain null until Titan AI Workforce accepts/routes the conversation and selects an employee/task. Chatbot never fabricates those authority-bearing identities.
