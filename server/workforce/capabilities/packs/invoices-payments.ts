import type { CapabilityPack } from '../types.ts';

/** Invoices & Payments capability pack (issue 489). Roles live in server/workforce/catalogue/roles. Guide: docs/CAPABILITY_PACKS.md. */
export const pack: CapabilityPack = {
  id: "invoices-payments",
  version: '2.0.0',
  name: "Invoices & Payments",
  description:
    "Getting paid: check payments against invoices, prepare reminders for overdue invoices and take in disputes, with every send approved and no money moved by an agent.",
  recordOwner: "business-management",
  primaryTeams: ["finance-admin"],
  workload: "standard",
  releaseState: 'planned',
  assistant: { roleId: "payment-reconciliation-check" },
  roles: [
    {
      roleId: "invoice-reminder",
      teams: ["finance-admin"],
    },
    {
      roleId: "payment-reminder",
      teams: ["finance-admin"],
      duties: [
        {
          id: "overdue-reminders",
          trigger: {
            type: "schedule",
            every: "1d",
            at: "09:30",
          },
          task: "List overdue invoices and draft a polite reminder for each, for owner approval.",
          tools: ["invoices.list", "customer_messages.draft"],
        },
      ],
    },
    {
      roleId: "collections-follow-up",
      teams: ["finance-admin"],
    },
    {
      roleId: "dispute-intake",
      teams: ["finance-admin"],
    },
    {
      roleId: "payment-reconciliation-check",
      teams: ["finance-admin"],
      duties: [
        {
          id: "weekly-reconciliation",
          trigger: {
            type: "schedule",
            every: "7d",
            at: "08:00",
          },
          task: "Match the week's payments to invoices and raise a staff task for anything that does not match.",
          tools: ["invoices.list", "payments.list", "staff_tasks.create"],
        },
      ],
    },
  ],
  notes: [
    "No refunds, charges or payment details collected by an agent (issue 489 task 10).",
    "An invoice.paid event is not raised yet.",
  ],
};
