> **Current scope:** [Titan Zero cleaning-business architecture](https://github.com/Masterleeaus/Titan-Zero/blob/main/docs/FINAL_PRODUCT_ARCHITECTURE.md) and [MVP scope](https://github.com/Masterleeaus/Titan-Zero/blob/main/docs/MVP_SCOPE.md) govern all new work. One native application, tenant and runtime; cleaning vertical only. Independent Free local plugin, approved draft-only trials, paid Assistant/Team and Booking to Payment. Historical names, donor capabilities and old proposals below are reference material, not separate products, deployment targets or authority to expand scope. Preserve technical evidence and compatibility contracts.

# Marketing and Omnichannel Inbox — source boundaries

Issue #52 implementation pass: the authenticated server `GET /api/desk-mode` remains the sole mode discovery source. The server's `comms` mode contains two user-visible destinations: **Marketing** and **Omnichannel Inbox**. These are not independently authorized tenant identities.

- UI entry points: `/app/modes/marketing` and `/app/modes/inbox`.
- Inbox UI: `/app/chatbot-inbox`, behind `VITE_ENABLE_CHATBOT_INBOX=true` and authenticated mode lookup.
- The mode selector is URL-based so reloading a destination retains the selection. It never persists a company ID.
- Company identity and roles must be resolved by server auth/session middleware for all data operations; UI-only guards are not sufficient.
- The feature gate and mode guard return informative unavailable screens instead of accidentally advertising a working inbox.
- The existing server host-based module guards remain authoritative for guarded APIs.

**Not complete:** company-specific capability provisioning, authorized company switching, comprehensive server enforcement of every marketing/inbox API and a live channel integration test. This work does not close #52.

## Host-bound availability

The client treats `source: "default"` as unverified. The server `/api/desk-mode` endpoint rejects unknown and repeated Host values with HTTP 404 before returning mode discovery. X-Forwarded-Host and browser-supplied company parameters are never sources of server authorization.
