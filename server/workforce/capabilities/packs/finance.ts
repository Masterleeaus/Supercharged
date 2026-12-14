import type { CapabilityPack } from '../types.ts';

/** Finance capability pack (issue 489). Roles live in server/workforce/catalogue/roles. Guide: docs/CAPABILITY_PACKS.md. */
export const pack: CapabilityPack = {
  id: "finance",
  version: '2.0.0',
  name: "Finance",
  description:
    "The books: a weekly business report, supplier bill checks and stock reorder suggestions. No accounting writes or financial commitments by an agent.",
  recordOwner: "business-management",
  primaryTeams: ["finance-admin"],
  workload: "standard",
  releaseState: 'planned',
  assistant: { roleId: "weekly-business-report" },
  roles: [
    {
      roleId: "weekly-business-report",
      teams: ["finance-admin"],
    },
    {
      roleId: "supplier-bill-check",
      teams: ["finance-admin"],
      duties: [
        {
          id: "weekly-bill-check",
          trigger: {
            type: "schedule",
            every: "7d",
            at: "08:30",
          },
          task: "Check the week's supplier bills against purchase orders and raise a staff task for any mismatch.",
          tools: ["supplier_bills.list", "purchase_orders.list", "staff_tasks.create"],
        },
      ],
    },
    {
      roleId: "stock-reorder-suggestions",
      teams: ["finance-admin"],
      duties: [
        {
          id: "weekly-reorder",
          trigger: {
            type: "schedule",
            every: "7d",
            at: "09:00",
          },
          task: "List stock items below their reorder level and raise one staff task with suggested amounts.",
          tools: ["inventory.list", "staff_tasks.create"],
        },
      ],
    },
  ],
  notes: ["A fixed weekly digest with no judgement belongs in Smart Tasks (issue 613)."],
};
