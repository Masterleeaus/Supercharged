# Titan Zero capability map

This is the current product catalogue and source map, not a production status report. [MVP scope](MVP_SCOPE.md) governs launch; [roadmap](ROADMAP.md) governs expansion. Verify route mounts, permissions, provider connectivity and actual end-to-end behavior before enabling or advertising any capability.

| Capability | Launch scope | Source area |
| --- | --- | --- |
| Native identity, company membership, permission checks, entitlement and audit | Required | `server/auth/`, `server/middleware/`, `server/routes/` |
| Customers, properties, services, bookings, quotes, jobs, staff, invoices and payment status | Required | `server/modules/business/`, `server/modules/booking-agent/`, `client/src/pages/` |
| Plug-and-play onboarding and editable defaults | Required | `server/modules/starter-packs/`, `client/` |
| Reactive Assistant and shared bounded model runtime | Required | `server/workforce/`, `server/services/`, `server/intelligence/` |
| Sales, Operations and Finance Administration Agent Teams | Required | `server/workforce/` |
| Smart Tasks: booking reminder, quote follow-up, overdue invoice reminder, safe job completion | Required | `server/workforce/smart-tasks/` |
| Front Desk signed connection and independent Free local booking | Required | `server/routes/core/`, WordPress plugin |
| Advanced chatbot, knowledge, inbox, messaging and hosted voice | Post-MVP | `server/modules/chatbot/`, `server/modules/inbox/`, `server/modules/comms/`, `server/engines/` |
| Growth and Customer Service Agent Teams, additional Smart Tasks and growth campaigns | Post-MVP | `server/workforce/`, `server/modules/campaigns/`, `server/modules/marketing/` |
| Broad connectors, field workflows, competencies, learning and site tools | Post-MVP | `server/connectors/`, `server/integrations/`, `server/workforce/courses/` |

All capabilities share native company authority, typed policy and approval, canonical records, deterministic-first processing and verified receipts. For detailed local contracts see [workspace architecture](UNIFIED_WORKSPACE_ARCHITECTURE.md), [AI workforce architecture](AI_WORKFORCE_ARCHITECTURE.md), [intelligence](UNIFIED_INTELLIGENCE_ARCHITECTURE.md), [Smart Tasks](SMART_TASKS.md), [capability registry](CAPABILITY_REGISTRY.md) and [status](../STATUS.md).

The previous dated code inventory is preserved in [Git history](https://github.com/Masterleeaus/Titan-Zero/blob/451822d915c19dc77edab2e90124689c4ab5ee03/docs/CAPABILITIES.md); it is not current release evidence.
