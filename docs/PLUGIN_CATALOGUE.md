# Titan Zero plugin catalogue: website against code (#489 task 1)

Checked on 14 December 2026 against the website source (`Masterleeaus/Titan-zero-website`, `plugins/index.html`, commit 49a192e) and this repository. A page or a pack file is not proof that something works. Every capability below stays planned until its handlers, permissions, tests and deployment are checked (#489 task 18).

Each plugin has one capability pack in `server/workforce/capabilities/packs/` with the same id. All packs are `planned`.

## Scheduling & Enquiries

- Website: "Available from support". AI Assistant A$29, Agent Team A$99 (standard workload).
- Owning repository: `Masterleeaus/Titan-Zero-Trades-Front-Desk`, plugin folder `titan-zero-scheduling-enquiries-manager`.
- Booking authority: the plugin when standalone; Scheduled when integrated (#489 task 4).
- Pack: Assistant `front-desk-enquiry-reception`; Team led by `front-desk-supervisor` with booking coordinator, callback follow-up and quote intake.
- Still needed before it can be switched on: the Front Desk contract serving `assistant.turn` and `agent.run`, and a handler for `booking_requests.create` (#364, #477).

## Workspace & Customers

- Website: planned. A$19 and A$79 (light).
- Owning repository: not named on the website.
- Pack: Assistant `customer-data-hygiene`; Team led by `complaint-triage`. Merges always need review.

## Quotes & Pricing

- Website: planned. A$29 and A$99 (standard).
- Owning repository: not named on the website.
- Pack: Assistant `trades-quote-drafting-assist`; Team led by `trades-quote-request-intake`. Agents never set a price.

## Invoices & Payments

- Website: planned. A$29 and A$99 (standard).
- Owning repository: not named on the website.
- Pack: Assistant `payment-reconciliation-check`; Team led by `invoice-reminder`. Reminders, refunds and payment plans always wait for the owner.

## Jobs & Operations

- Website: planned. A$29 and A$99 (standard).
- Job authority: Sorted (#489 task 7).
- Pack: Assistant `trades-job-notes-summariser`; Team led by `trades-job-scheduling-coordinator`.

## Marketing & Promotions

- Website: planned. A$39 and A$129 (heavy).
- Pack: Assistant `review-monitor`; Team led by `lapsed-customer-reactivation`. Every send waits for approval.

## Social Media Manager

- Website: planned. A$39 and A$129 (heavy).
- No pack yet. There are no social roles, tools or connector in this repository, and the website must not claim one (#489 task 9).

## Teams & Payroll

- Website: planned. A$19 and A$79 (light).
- Pack: Assistant `staff-roster-suggestions`; Team with timesheet check and licence expiry tracking. No payroll submission.

## Finance Manager

- Website: planned. A$29 and A$99 (standard).
- Pack: Assistant `weekly-business-report`; Team with supplier bill check, payment reconciliation and stock reorder suggestions. No accounting writes.

## Open questions for the owner

- Which repository owns each of the eight planned plugins.
- The WordPress slug for each planned plugin. The packs assume `titan-zero-<plugin-id>-manager`.
- Whether Social Media Manager should stay on the website before a social connector exists.
