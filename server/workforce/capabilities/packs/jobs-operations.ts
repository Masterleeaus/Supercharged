import type { CapabilityPack } from '../types.ts';

/** Jobs & Operations: see docs/CAPABILITY_PACKS.md. Roles live in server/workforce/catalogue/roles. */
export const pack: CapabilityPack = {
  id: "jobs-operations",
  version: '1.0.0',
  name: "Jobs & Operations",
  description:
    "AI for the working day: an Assistant that summarises job notes, and a Team that plans the schedule, checks parts and follows up finished jobs.",
  target: { kind: 'wordpress_plugin', slug: "titan-zero-jobs-operations-manager" },
  workload: "standard",
  releaseState: 'planned',
  assistant: { roleId: "trades-job-notes-summariser" },
  team: {
    coordinator: "trades-job-scheduling-coordinator",
    members: [
      { roleId: "trades-technician-dispatch-support" },
      {
        roleId: "trades-parts-and-materials-check",
        duties: [
          {
            id: "daily-parts-check",
            trigger: { type: "schedule", every: "1d", at: "06:30" },
            task: "Check parts and stock for today's jobs and list anything short for a person.",
            tools: ["work_orders.list", "inventory.stock.list"],
          },
        ],
      },
      { roleId: "trades-reschedule-and-access-handler" },
      {
        roleId: "field-daily-schedule-brief",
        duties: [
          {
            id: "morning-schedule-brief",
            trigger: { type: "schedule", every: "1d", at: "06:00" },
            task: "Summarise today's visits and who is on each, for the team lead.",
            tools: ["project_visits.list", "work_orders.list", "users.list"],
          },
        ],
      },
    ],
  },
  notes: [
    "Planned on the website catalogue (issue 489). A job.completed event is not raised yet.",
  ],
};
