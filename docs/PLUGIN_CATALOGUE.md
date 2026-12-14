# Titan Zero plugin catalogue: website against code (#489 task 1)

Checked on 14 December 2026 against the website source (`Masterleeaus/Titan-zero-website`, `plugins/index.html`, commit 49a192e) and this repository. A page or a pack file is not proof that something works. Every capability below stays planned until its handlers, permissions, tests and deployment are checked (#489 task 18).

Updated the same day for the new direction in #489: the nine plugins are nine capability packs that five shared Agent Teams use (Sales, Customer Service, Growth, Operations, Finance Administration). They are not nine separate AI teams. Each plugin is a planned plugin connection in `server/workforce/capabilities/connections/` that brings its pack. All packs and connections are `planned`. The guide is `docs/CAPABILITY_PACKS.md`.

## Scheduling & Enquiries

- Website: "Available from support". AI Assistant A$29, Agent Team A$99 (standard workload).
- Owning repository: `Masterleeaus/Titan-Zero-Trades-Front-Desk`, plugin folder `titan-zero-scheduling-enquiries-manager`.
- Booking authority: the plugin when standalone; Scheduled when integrated (#489 task 4).
- Pack `scheduling-enquiries`, records owned by Scheduled. Assistant `front-desk-enquiry-reception`. Front Desk keeps its five roles as workflows, not a sixth team: reception, the supervisor (now a workflow router) and callback follow-up on Customer Service, the booking coordinator on Operations, quote intake on Sales.
- Still needed before it can be switched on: the Front Desk contract serving `assistant.turn` and `agent.run`, and a handler for `booking_requests.create` (#364, #477).

## Workspace & Customers

- Website: planned. A$19 and A$79 (light).
- Owning repository: not named on the website.
- Pack `workspace-customers`, records owned by Sorted. Assistant `customer-data-hygiene`. New customer onboarding on Sales; data hygiene, complaint triage and warranty callbacks on Customer Service. Merges always need review.

## Quotes & Pricing

- Website: planned. A$29 and A$99 (standard).
- Owning repository: not named on the website.
- Pack `quotes-pricing`, records owned by Sorted. Assistant `trades-quote-drafting-assist`. Quote intake, drafting and follow-up on Sales; Finance Administration is a primary team for pricing checks. Agents never set a price.

## Invoices & Payments

- Website: planned. A$29 and A$99 (standard).
- Owning repository: not named on the website.
- Pack `invoices-payments`, records owned by Sorted. Assistant `payment-reconciliation-check`. All five roles on Finance Administration. Reminders, refunds and payment plans always wait for the owner.

## Jobs & Operations

- Website: planned. A$29 and A$99 (standard).
- Job authority: Sorted (#489 task 7).
- Pack `jobs-operations`, records owned by Sorted. Assistant `trades-job-notes-summariser`. All six roles on Operations.

## Marketing & Promotions

- Website: planned. A$39 and A$129 (heavy).
- Pack `marketing-promotions`. Assistant `review-monitor`. All four roles on Growth. Every send waits for approval.

## Social Media Manager

- Website: planned. A$39 and A$129 (heavy).
- Pack `social-media` exists on Growth with no roles yet. There are no social roles, tools or connector in this repository, and the website must not claim one (#489 task 9).

## Teams & Payroll

- Website: planned. A$19 and A$79 (light).
- Pack `teams-payroll`, records owned by Sorted. Assistant `staff-roster-suggestions`. Roster suggestions and licence expiry tracking on Operations; timesheet check on Finance Administration. No payroll submission.

## Finance Manager

- Website: planned. A$29 and A$99 (standard).
- Pack `finance`, records owned by Sorted. Assistant `weekly-business-report`. Weekly report, supplier bill check and stock reorder suggestions on Finance Administration. No accounting writes.

## Open questions for the owner

- Which repository owns each of the eight planned plugins.
- The WordPress slug for each planned plugin. The connections assume `titan-zero-<pack-id>-manager`.
- Whether Social Media Manager should stay on the website before a social connector exists.
