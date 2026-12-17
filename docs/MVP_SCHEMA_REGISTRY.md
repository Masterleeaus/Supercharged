# MVP schema registry — canonical active domains

Refs #250, #251, #252, #253, #254, #629, #630, #477. Source baseline: [72a93e5](https://github.com/Masterleeaus/Supercharged/tree/72a93e5210c948c9f745704dd5d08d7ca5c914ef) (booking handoff merged). This is a source reconciliation, not a live database audit or a declaration of release acceptance. The [MVP scope](MVP_SCOPE.md) takes precedence over the historical [tenancy inventory](TENANCY-INVENTORY.md); the [safe migration runner](../scripts/run-safe-migration.mjs) is the ordered source of migration authority. No Central/Logto approval or schema authority is required. Do not alter historical migration files to correct this inventory.

## Classification and ownership

- **T**: tenant-owned, with an explicit company identity. Access must be scoped to the authenticated company; composite foreign keys protect related tenant records where specified.
- **A**: account-owned authentication record, deliberately not a company-owned business record. The native auth boundary must verify the account and its current membership before tenant access.
- **G**: global technical ledger/registry with an explicitly limited owner. Never expose through a generic tenant CRUD interface.
- **R**: retired or deferred/reference data; not a second canonical writer. Existing schema does not imply a feature is enabled.
- RLS statements below describe the reviewed SQL, not a claim that all runtime roles are restricted or every route uses withTenant(). The 0031 migration can skip absent tables and preserves an application-role access policy; its presence is not sufficient proof of isolation.

## Identity, membership and audit

| Table | Class / owner | Ordered source and key / access notes |
| --- | --- | --- |
| users | A / native auth #471 | Existing base account table; varchar account ID referenced by 0017 and 0042; legacy company_id is a backfill input, not membership authority. Base creation and recovery/session coverage require separate reconciliation. |
| companies | T registry / #471, #250 | 0014 and 0041a; UUID id is the tenant key itself, not an additional company_id. Restricted role SELECT policy matches id to app.company_id. |
| user_company_memberships | T relationship / #471 | 0017, 0040, 0041, 0041a; PK (user_id, company_id), company index, user FK and company FK; role is non-null. Membership resolution precedes tenant context; don't grant generic user-directory access. |
| company_invitations | T / #471 | 0041, 0041a; company index, one open invitation per email constraint, user and company FKs, restricted tenant policy. |
| company_role_changes | T / #471 | 0041, 0041a; company/time index, company FK, restricted SELECT/INSERT, no UPDATE/DELETE/TRUNCATE for desk_app. |
| user_two_step; user_two_step_backup_codes; two_step_challenges | A / #471 | 0042; account FK; unique account/code hash or token hash, challenge expiration index; PUBLIC access revoked. Not tenant CRUD. |
| audit_logs | T receipts with legacy unscoped rows / #251, #629 | 0031, 0044a, 0050; company index and scoped read/insert policies; 0050 business actor and append functions. 0044a allows nullable legacy company_id and retains earlier policies: do not claim globally append-only or universally NOT NULL. |

## Business management — one canonical writer (#629)

| Table | Class | Ordered source and key / access notes |
| --- | --- | --- |
| clients | T | 0014, 0044; company FK, (company_id,id) unique, company index, non-null company/name, tenant policy. |
| properties | T | 0014, 0044, 0047; same-company client FK, company index and composite unique keys, non-null company/client/address, tenant policy. |
| property_contacts | T, deferred unless active route established | 0014; company/property/client FKs and company index. Do not infer mounted contact CRUD or effective RLS from declaration. |
| business_services | T | 0046; canonical quote and booking catalogue, company FK, composite unique company/id, tenant policy. |
| estimates | T | 0014, 0047, 0051, 0054; same-company customer/property/job/service/booking/visit FKs, one linked job and booking per quote linkage, scoped creation key, price snapshot, total consistency and tenant policy. |
| work_orders | T | 0014, 0047, 0049; company/customer/property FKs, composite company/client/id, tenant policy and guarded completion. |
| visits | T | 0014, 0049; same-company job FK, company/job index, positive interval, tenant policy, staff membership and status/evidence trigger. |
| visit_checklist_items; job_signoffs | T | 0014, 0049; company/visit linkage, restricted read access used by completion guard; not evidence of a mounted editing feature. |
| service_invoices | T | 0048; company/customer/quote/job FKs with tenant-safe parent keys, tenant policy; distinct from platform subscription invoices. |
| service_invoice_payments | T | 0048; same-company invoice FK, tenant policy; receipt ledger, not an external payment processor. |

Staff identity is the native user plus current company membership. 0049 and 0050 expose narrow membership/role/staff functions instead of granting the business role unrestricted users-table access. Quote and job identity remain distinct; booking conversion preserves the immutable service and price snapshot. No new Sorted tables or duplicate domain writers.

## Scheduling and booking — #630

| Table | Class | Ordered source and key / access notes |
| --- | --- | --- |
| chatbot_booking_calendars | T | 0052; composite company/id and company/number uniqueness, restricted tenant policy. |
| chatbot_appointments | T | 0052, 0053; same-company calendar/conversation/service FKs, confirmed-start uniqueness, company/calendar/time and staff/time indexes, version and service snapshot checks, tenant policy. Canonical booking authority. |
| chatbot_booking_reminders | T | 0052; composite appointment FK and due index, tenant policy. Confirm worker path separately. |
| chatbot_booking_settings | T | 0052; unique company, tenant policy. |
| chatbot_booking_requests | T | 0052; same-company appointment FK, retry ledger and tenant policy. |
| chatbot_booking_holds | T | 0052; same-company calendar FK, user FK, company/id uniqueness and live-hold index; tenant policy. |
| chatbot_booking_customer_links | T | 0054; same-company booking/customer/property FKs, verifier user FK; forced RLS, restricted read and insert. No automatic email/name identity binding. |
| chatbots; chatbot_conversations; chatbot_messages | T supporting legacy domain | 0010c; same-company chatbot and conversation linkage. Conversation FK is optional on appointments. Broad chatbot authoring and messaging are Post-MVP; verify effective route access rather than promoting them by association. |

The booking authority is not the legacy generic appointments table or the old Scheduled mirror. Treat those as R unless their current consumer is explicitly inventoried and mapped to canonical booking before retirement. A staff user FK alone is not proof of current same-company membership; the API and transaction checks must establish this.

## Front Desk and retired identity — #477, #632

| Table | Class | Ordered source and key / access notes |
| --- | --- | --- |
| tzfd_site_connections | T | 0030; UUID id, company_id NOT NULL, company/status index, one active site and unique pairing code hash; restricted tenant policy for admin routes, owning role used to resolve pre-tenant pairing/signature identity. 0073 adds default-deny paid Assistant/Team grants tied to paired_at and last grant actor/time; same row and tenant boundary. Historical migration has no company FK. |
| tzfd_request_nonces | G / signed site replay ledger | 0030; PK (site_id,nonce), expiration index, PUBLIC access revoked; no company_id because pre-tenant site lookup precedes verified tenant resolution. |
| tzfd_company_plans | T / Front Desk entitlement | 0038; company_id PK, RLS enabled, PUBLIC access revoked. Historical migration has no company FK. |
| central_signin_archive; central_signin_archive_runs | R / authorized archive and reconciliation only | 0039; archive source/time index, RLS enabled; retention and retrieval controls are separate operator obligations. No runtime identity authority. |

Standalone WordPress booking remains locally owned when disconnected. Connected booking must use the canonical Supercharged appointment authority; site pairing/hosted AI support does not prove the connected booking handoff works. The 0030/0038 missing company FK, owner-role exceptions, and verified current-company binding need explicit disposition before release; never assume every historical row belongs to a valid company.

## Migration order and verification gaps

The active business migration subsequence is 0044 → 0044a → 0046 → 0047 → 0048 → 0049 → 0050 → 0051 → 0052 → 0053 → 0054. The omitted 0045 is not a registered migration. Preserve published filenames, journal indices and runner order; use forward migrations for corrections. 0014 is an earlier creation source for companies and field-work records even though later migrations create/reconcile and constrain them again. The earlier historical statement that 0014 did not create those tables is stale.

Remaining #250/#251–#254 work:

- Reconcile base users, registration/recovery, refresh/session and verification records, the actual platform entitlement path, and any active service identity records with their source migrations and ownership.
- Inventory actual mounted routes, workers and WebSocket paths for the above records; prove all tenant-bound access uses a verified company and restricted transaction. Explicitly classify any remaining active plugin tables, legacy mirror consumers and raw SQL.
- Compare actual disposable PostgreSQL catalog (including grants, constraints, indexes, RLS/FORCE and ownership) against this registry after fresh, upgrade, rollback and re-apply. Preserve intentional account/global exceptions. Do not infer effective privileges from SQL text alone.
- Review unresolved historical null scopes, Front Desk company FK gaps, and optional conversation/legacy dependencies. Any correction is a separate scoped implementation with data reconciliation and rollback.
- Link complete two-company/negative tests and current-head CI, Front Desk disconnected/connected staging, and actual donor data reconciliation. Existing historical inventory remains reference for dormant tables; no dormant table is promoted solely because it appears in the schema.

This file does not close #250 or certify production readiness. It records the reviewed source slice and the outstanding acceptance work rather than reopening deferred module parity.
