import type { CapabilityPack } from '../types.ts';

/** Workspace & Customers: see docs/CAPABILITY_PACKS.md. Roles live in server/workforce/catalogue/roles. */
export const pack: CapabilityPack = {
  id: "workspace-customers",
  version: '1.0.0',
  name: "Workspace & Customers",
  description:
    "AI for customer records: an Assistant that looks up and tidies customer details, and a Team that welcomes new customers, finds duplicates and triages complaints.",
  target: { kind: 'wordpress_plugin', slug: "titan-zero-workspace-customers-manager" },
  workload: "light",
  releaseState: 'planned',
  assistant: { roleId: "customer-data-hygiene" },
  team: {
    coordinator: "complaint-triage",
    members: [
      {
        roleId: "new-customer-onboarding",
        duties: [
          {
            id: "welcome-new-customers",
            trigger: { type: "schedule", every: "1d", at: "10:00" },
            task: "Draft a welcome note for each customer added yesterday, for a person to review and send.",
            tools: ["clients.list", "customer_messages.draft"],
          },
        ],
      },
      {
        roleId: "customer-data-hygiene",
        duties: [
          {
            id: "weekly-duplicate-check",
            trigger: { type: "schedule", every: "7d", at: "08:00" },
            task: "List likely duplicate customer records and suggest merges for a person to approve.",
            tools: ["client_duplicates.list", "client_merge_suggestions.create"],
          },
        ],
      },
      { roleId: "warranty-callback-intake" },
    ],
  },
  notes: [
    "Planned on the website catalogue (issue 489).",
  ],
};
