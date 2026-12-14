import type { CapabilityPack } from '../types.ts';

/** Marketing & Promotions capability pack (issue 489). Roles live in server/workforce/catalogue/roles. Guide: docs/CAPABILITY_PACKS.md. */
export const pack: CapabilityPack = {
  id: "marketing-promotions",
  version: '2.0.0',
  name: "Marketing & Promotions",
  description:
    "Repeat work and reputation: watch reviews, win back lapsed customers, ask for referrals and send service reminders, only to customers who agreed and with every send approved.",
  recordOwner: "supercharged",
  primaryTeams: ["growth"],
  workload: "heavy",
  releaseState: 'planned',
  assistant: { roleId: "review-monitor" },
  roles: [
    {
      roleId: "review-monitor",
      teams: ["growth"],
      duties: [
        {
          id: "daily-review-watch",
          trigger: {
            type: "schedule",
            every: "1d",
            at: "08:00",
          },
          task: "Check new reviews and raise an alert for any low rating so a person can reply.",
          tools: ["reviews.list", "review_alerts.create"],
        },
      ],
    },
    {
      roleId: "lapsed-customer-reactivation",
      teams: ["growth"],
    },
    {
      roleId: "service-due-reminder",
      teams: ["growth"],
      duties: [
        {
          id: "service-due-sweep",
          trigger: {
            type: "schedule",
            every: "1d",
            at: "09:00",
          },
          task: "List customers due for a service this fortnight and draft reminders for owner approval.",
          tools: ["service_schedules.list", "customer_messages.draft"],
        },
      ],
    },
    {
      roleId: "referral-request",
      teams: ["growth"],
      duties: [
        {
          id: "weekly-referral-asks",
          trigger: {
            type: "schedule",
            every: "7d",
            at: "10:00",
          },
          task: "List customers whose job finished well in the last fortnight and draft a referral ask for owner approval.",
          tools: ["clients.get", "customer_messages.draft"],
        },
      ],
    },
  ],
  notes: ["Consent, opt-out and quiet hours apply to every draft (issue 336)."],
};
