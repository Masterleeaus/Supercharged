import type { CapabilityPack } from '../types.ts';

/** Invoices & Payments: see docs/CAPABILITY_PACKS.md. Roles live in server/workforce/catalogue/roles. */
export const pack: CapabilityPack = {
  id: "invoices-payments",
  version: '1.0.0',
  name: "Invoices & Payments",
  description:
    "AI for getting paid: an Assistant that checks payments against invoices, and a Team that chases overdue invoices and takes in disputes, with every send approved by the owner.",
  target: { kind: 'wordpress_plugin', slug: "titan-zero-invoices-payments-manager" },
  workload: "standard",
  releaseState: 'planned',
  assistant: { roleId: "payment-reconciliation-check" },
  team: {
    coordinator: "invoice-reminder",
    members: [
      {
        roleId: "payment-reminder",
        duties: [
          {
            id: "overdue-reminders",
            trigger: { type: "schedule", every: "1d", at: "09:30" },
            task: "List invoices past due and draft reminders; every send waits for owner approval.",
            tools: ["invoices.list", "customer_messages.draft"],
          },
        ],
      },
      { roleId: "collections-follow-up" },
      { roleId: "dispute-intake" },
      {
        roleId: "payment-reconciliation-check",
        duties: [
          {
            id: "weekly-reconciliation",
            trigger: { type: "schedule", every: "7d", at: "08:00" },
            task: "Match the week's payments to invoices and raise one staff task for anything that does not match.",
            tools: ["invoices.list", "payments.list", "staff_tasks.create"],
          },
        ],
      },
    ],
  },
  notes: [
    "Planned on the website catalogue (issue 489). An invoice.paid event is not raised yet.",
  ],
};
