import type { CapabilityPack } from '../types.ts';

/** Teams & Payroll: see docs/CAPABILITY_PACKS.md. Roles live in server/workforce/catalogue/roles. */
export const pack: CapabilityPack = {
  id: "teams-payroll",
  version: '1.0.0',
  name: "Teams & Payroll",
  description:
    "AI for staff admin: an Assistant that suggests rosters, and a Team that checks timesheets and tracks expiring licences and certificates.",
  target: { kind: 'wordpress_plugin', slug: "titan-zero-teams-payroll-manager" },
  workload: "light",
  releaseState: 'planned',
  assistant: { roleId: "staff-roster-suggestions" },
  team: {
    coordinator: "staff-roster-suggestions",
    members: [
      {
        roleId: "timesheet-check",
        duties: [
          {
            id: "weekly-timesheet-check",
            trigger: { type: "schedule", every: "7d", at: "07:00" },
            task: "Check last week's timesheets against visits and flag gaps for a person.",
            tools: ["timesheets.list", "timesheet_flags.create"],
          },
        ],
      },
      {
        roleId: "compliance-expiry-tracker",
        duties: [
          {
            id: "weekly-expiry-check",
            trigger: { type: "schedule", every: "7d", at: "07:30" },
            task: "List staff licences and certificates expiring in the next 60 days and raise staff tasks.",
            tools: ["compliance_documents.list", "staff_tasks.create"],
          },
        ],
      },
    ],
  },
  notes: [
    "Planned on the website catalogue (issue 489). Payroll runs stay with a person.",
  ],
};
