import type { CapabilityPack } from '../types.ts';

/** Workspace & Customers capability pack (issue 489). Roles live in server/workforce/catalogue/roles. Guide: docs/CAPABILITY_PACKS.md. */
export const pack: CapabilityPack = {
  id: "workspace-customers",
  version: '2.0.0',
  name: "Workspace & Customers",
  description:
    "Customer records for every team: look up and tidy customer details, welcome new customers, find duplicates and take in complaints and warranty callbacks.",
  recordOwner: "business-management",
  primaryTeams: ["sales", "customer-service"],
  workload: "light",
  releaseState: 'planned',
  assistant: { roleId: "customer-data-hygiene" },
  roles: [
    {
      roleId: "customer-data-hygiene",
      teams: ["customer-service"],
      duties: [
        {
          id: "weekly-duplicate-check",
          trigger: {
            type: "schedule",
            every: "7d",
            at: "08:00",
          },
          task: "Find likely duplicate customer records and suggest merges for a person to review.",
          tools: ["client_duplicates.list", "client_merge_suggestions.create"],
        },
      ],
    },
    {
      roleId: "new-customer-onboarding",
      teams: ["sales"],
      duties: [
        {
          id: "welcome-new-customers",
          trigger: {
            type: "schedule",
            every: "1d",
            at: "10:00",
          },
          task: "List customers added since yesterday and draft a welcome message for each, for a person to approve.",
          tools: ["clients.list", "customer_messages.draft"],
        },
      ],
    },
    {
      roleId: "complaint-triage",
      teams: ["customer-service"],
    },
    {
      roleId: "warranty-callback-intake",
      teams: ["customer-service"],
    },
  ],
  notes: ["Customer records belong to Sorted until a tested migration moves them (issue 614)."],
};
