# Coordinated Pass 5 — Titan Hub/BOS/Go Surface Profile Binding

Chatbot remains Titan's primary UI and now exposes three stable presentation/routing profiles:

- `titan-hub` → customer → Customer Service Workforce route
- `titan-bos` → business → Workforce management route
- `titan-go` → worker → Operations Workforce route

These are UI surface profiles, not AI employee runtime profiles. `runtime_profile_id` remains null at the Chatbot boundary. Titan AI Workforce selects and binds the actual employee runtime profile after routing. The surface profile grants no execution authority.
