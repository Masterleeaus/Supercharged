# Capability packs: give any plugin or app an AI Assistant or Agent Team

A capability pack is one small file that says which AI agents work inside a WordPress plugin, an app or a connector.

- **Assistant**: one agent that answers people inside the plugin or app. It never acts on its own, and it runs at most at "suggest" autonomy.
- **Agent Team**: a coordinator plus members. Members can also work on their own, on a schedule or when something happens (a new booking, a new message). An Agent Team includes the Assistant when the pack has one.

Packs only group roles from the role catalogue (`server/workforce/catalogue/roles/`). The roles still decide what each agent may do: its tools, risk levels, autonomy and guardrails. A pack cannot add a tool, a prompt, a price or company data.

## Make a new pack

One command:

```
node scripts/new-capability-pack.mjs woo-orders --target wordpress:woocommerce
```

Targets:

- `wordpress:<plugin-slug>` for any WordPress plugin.
- `wordpress:<plugin-slug>:tzfd` for a plugin that talks to Supercharged over the Front Desk AI contract (`tzfd-ai/1`).
- `app:<app-id>` for any app, for example `app:sorted`.
- `connector:<connector-id>` for a connector, for example `connector:jobber`.

With only a target, the command writes the pack and three safe starter roles: an assistant, a coordinator and a worker with one daily check. Starter roles only read a customer record and raise staff tasks. They send nothing.

To reuse roles that already exist:

```
node scripts/new-capability-pack.mjs sorted-billing --target app:sorted \
  --assistant payment-reconciliation-check \
  --coordinator invoice-reminder --member payment-reminder
```

Other options: `--name`, `--description`, `--workload light|standard|heavy`, `--no-assistant`, `--no-team`, `--dry-run`.

Then run:

```
node --test --experimental-transform-types tests/workforce/capability-packs.test.mjs tests/workforce/role-hygiene.test.mjs
```

## What a pack file holds

See `server/workforce/capabilities/packs/scheduling-enquiries.ts` for a full example.

- `id`, `version`, `name`, `description`: what the catalogue page shows.
- `target`: the plugin, app or connector.
- `workload`: light, standard or heavy, matching the website price bands.
- `releaseState`: `planned` (shown, cannot be switched on) or `available`.
- `assistant.roleId`: the role that answers as the Assistant.
- `team.coordinator`: the role that receives the team's work first.
- `team.members`: the other roles. Each can have `duties`.
- `team.limits`: optional. `maxRunsPerDay` (default 24, at most 200) and `runBudget` per run.

A duty has an `id`, a `trigger` and a `task`:

- Schedule: `{ type: 'schedule', every: '1d', at: '09:00' }`. `every` is minutes, hours or days (`15m`, `2h`, `1d`), never faster than 15 minutes. `at` is the company's local time and only works with whole days.
- Event: `{ type: 'event', event: 'booking.created' }`. Events come from `server/connectors/bridge/events.ts`. Today only `booking.created` and `message.received` are raised.
- `task`: one or two plain sentences, 10 to 300 characters, with no addresses, numbers, links or keys.
- `tools`: optional, and each must be one of that member's own tools.

## The safety rules the checks enforce

- Every role named must exist in the catalogue.
- The coordinator delegates along each role's `handoffTo`, inside the team only. A member the coordinator cannot reach must have duties of its own, or the pack is refused.
- A pack can only be switched on (`available`) when every tool it uses has a real handler and every event it waits on is raised.
- Switching a pack on for a company also needs the plugin, app or connector to be connected for that company (for a WordPress site: paired). If that check is not supplied, the answer is no.
- Duties only queue runs. Starting a run, calling tools and asking for owner approval stay with the run engine and the approval ladder, so a duty can never skip an approval. Money, customer sends and deletes always wait for the owner.

## How it fits together (for developers)

- `server/workforce/capabilities/types.ts`: the format.
- `validate.ts`: `validateCapabilityPack` and `packReadiness`.
- `registry.ts`: list packs, find packs for a target, validate the catalogue.
- `assign.ts`: `planAssignment` checks everything and returns the agents to add; `applyAssignment` puts them on the company roster through `AgentRosterPort` (`server/workforce/roster.ts`), with one roster team id per pack.
- `proactive.ts`: `createProactiveTeam` turns duties into recurring jobs for `runtime/scheduler.ts` and an event dispatcher. Each duty run is a one-member team led by that duty's role.
- `context.ts` and `tool-status.ts`: build the real context from the catalogue, the bridge events, the Front Desk contract and the tool handlers.

## What is not wired yet

- No HTTP route or settings page switches a pack on. The functions are ready for one.
- Runs are queued but not executed, because the workforce has no model step yet (`runtime/compose.ts`).
- The Front Desk contract lists `assistant.turn` and `agent.run`, but only `faq.answer` and `faq.embed_query` are served today.
- Every shipped pack is `planned`. Social Media Manager has no pack: it needs a social connector and roles first.
