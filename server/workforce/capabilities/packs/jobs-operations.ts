import type { CapabilityPack } from '../types.ts';

/** Jobs & Operations capability pack (issue 489). Roles live in server/workforce/catalogue/roles. Guide: docs/CAPABILITY_PACKS.md. */
export const pack: CapabilityPack = {
  id: "jobs-operations",
  version: '2.0.0',
  name: "Jobs & Operations",
  description:
    "The working day: summarise job notes, brief crews each morning, check parts and help with dispatch and rescheduling. Job changes go through the job system.",
  recordOwner: "business-management",
  primaryTeams: ["operations"],
  workload: "standard",
  releaseState: 'planned',
  assistant: { roleId: "trades-job-notes-summariser" },
  roles: [
    {
      roleId: "trades-job-scheduling-coordinator",
      teams: ["operations"],
    },
    {
      roleId: "trades-technician-dispatch-support",
      teams: ["operations"],
    },
    {
      roleId: "trades-parts-and-materials-check",
      teams: ["operations"],
      duties: [
        {
          id: "daily-parts-check",
          trigger: {
            type: "schedule",
            every: "1d",
            at: "06:30",
          },
          task: "Check today's work orders for parts that are short and list them for a person.",
          tools: ["work_orders.list", "inventory.stock.list"],
        },
      ],
    },
    {
      roleId: "trades-reschedule-and-access-handler",
      teams: ["operations"],
    },
    {
      roleId: "field-daily-schedule-brief",
      teams: ["operations"],
      duties: [
        {
          id: "morning-schedule-brief",
          trigger: {
            type: "schedule",
            every: "1d",
            at: "06:00",
          },
          task: "Write a short brief of today's visits for each crew, for a person to check and share.",
          tools: ["project_visits.list", "work_orders.list", "users.list"],
        },
      ],
    },
    {
      roleId: "trades-job-notes-summariser",
      teams: ["operations"],
    },
  ],
  notes: [
    "Sorted owns jobs and field work; agents prepare briefs and proposals only (issue 489 task 11).",
    "A job.completed event is not raised yet.",
  ],
};
