import type { CapabilityPack } from '../types.ts';

/** Teams & Payroll capability pack (issue 489). Roles live in server/workforce/catalogue/roles. Guide: docs/CAPABILITY_PACKS.md. */
export const pack: CapabilityPack = {
  id: "teams-payroll",
  version: '2.0.0',
  name: "Teams & Payroll",
  description:
    "Staff admin: suggest rosters, check timesheets and track expiring licences and certificates. No payroll submission or employment decision by an agent.",
  recordOwner: "business-management",
  primaryTeams: ["operations", "finance-admin"],
  workload: "light",
  releaseState: 'planned',
  assistant: { roleId: "staff-roster-suggestions" },
  roles: [
    {
      roleId: "staff-roster-suggestions",
      teams: ["operations"],
    },
    {
      roleId: "compliance-expiry-tracker",
      teams: ["operations"],
      duties: [
        {
          id: "weekly-expiry-check",
          trigger: {
            type: "schedule",
            every: "7d",
            at: "07:30",
          },
          task: "List licences and certificates that expire within a month and raise a staff task for each.",
          tools: ["compliance_documents.list", "staff_tasks.create"],
        },
      ],
    },
    {
      roleId: "timesheet-check",
      teams: ["finance-admin"],
      duties: [
        {
          id: "weekly-timesheet-check",
          trigger: {
            type: "schedule",
            every: "7d",
            at: "07:00",
          },
          task: "Check last week's timesheets for gaps or unusual hours and flag them for a manager.",
          tools: ["timesheets.list", "timesheet_flags.create"],
        },
      ],
    },
  ],
  notes: [
    "Skilled is the authority for verified competencies; agents never grant one (issue 614).",
    "Payroll runs stay with a person.",
  ],
};
