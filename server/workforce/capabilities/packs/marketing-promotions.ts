import type { CapabilityPack } from '../types.ts';

/** Marketing & Promotions: see docs/CAPABILITY_PACKS.md. Roles live in server/workforce/catalogue/roles. */
export const pack: CapabilityPack = {
  id: "marketing-promotions",
  version: '1.0.0',
  name: "Marketing & Promotions",
  description:
    "AI for repeat work: an Assistant that watches reviews, and a Team that wins back lapsed customers, asks for referrals and sends service reminders, with sends approved by the owner.",
  target: { kind: 'wordpress_plugin', slug: "titan-zero-marketing-promotions-manager" },
  workload: "heavy",
  releaseState: 'planned',
  assistant: { roleId: "review-monitor" },
  team: {
    coordinator: "lapsed-customer-reactivation",
    members: [
      {
        roleId: "service-due-reminder",
        duties: [
          {
            id: "service-due-sweep",
            trigger: { type: "schedule", every: "1d", at: "09:00" },
            task: "List customers due for a service this fortnight and draft reminders for owner approval.",
            tools: ["service_schedules.list", "customer_messages.draft"],
          },
        ],
      },
      {
        roleId: "referral-request",
        duties: [
          {
            id: "weekly-referral-asks",
            trigger: { type: "schedule", every: "7d", at: "10:00" },
            task: "List customers whose job finished well in the last fortnight and draft a referral ask for owner approval.",
            tools: ["clients.get", "customer_messages.draft"],
          },
        ],
      },
      {
        roleId: "review-monitor",
        duties: [
          {
            id: "daily-review-watch",
            trigger: { type: "schedule", every: "1d", at: "08:00" },
            task: "Check new reviews and raise an alert for any low rating so a person can reply.",
            tools: ["reviews.list", "review_alerts.create"],
          },
        ],
      },
    ],
  },
  notes: [
    "Planned on the website catalogue (issue 489).",
  ],
};
