import type { CapabilityPack } from '../types.ts';

/** Finance Manager: see docs/CAPABILITY_PACKS.md. Roles live in server/workforce/catalogue/roles. */
export const pack: CapabilityPack = {
  id: "finance-manager",
  version: '1.0.0',
  name: "Finance Manager",
  description:
    "AI for the books: an Assistant that writes the weekly business report, and a Team that checks supplier bills and payments for anything that looks wrong.",
  target: { kind: 'wordpress_plugin', slug: "titan-zero-finance-manager" },
  workload: "standard",
  releaseState: 'planned',
  assistant: { roleId: "weekly-business-report" },
  team: {
    coordinator: "weekly-business-report",
    members: [
      { roleId: "payment-reconciliation-check" },
      {
        roleId: "supplier-bill-check",
        duties: [
          {
            id: "weekly-bill-check",
            trigger: { type: "schedule", every: "7d", at: "08:30" },
            task: "Check new supplier bills against purchase orders and raise a staff task for any mismatch.",
            tools: ["supplier_bills.list", "purchase_orders.list", "staff_tasks.create"],
          },
        ],
      },
      {
        roleId: "stock-reorder-suggestions",
        duties: [
          {
            id: "weekly-reorder",
            trigger: { type: "schedule", every: "7d", at: "09:00" },
            task: "Suggest stock to reorder from current levels, for a person to approve.",
            tools: ["inventory.list", "staff_tasks.create"],
          },
        ],
      },
    ],
  },
  notes: [
    "Planned on the website catalogue (issue 489).",
  ],
};
