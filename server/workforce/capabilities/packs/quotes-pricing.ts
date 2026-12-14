import type { CapabilityPack } from '../types.ts';

/** Quotes & Pricing capability pack (issue 489). Roles live in server/workforce/catalogue/roles. Guide: docs/CAPABILITY_PACKS.md. */
export const pack: CapabilityPack = {
  id: "quotes-pricing",
  version: '2.0.0',
  name: "Quotes & Pricing",
  description:
    "Quotes from the company's own rate card: take in quote requests, draft estimates for approval and follow up quotes that have gone quiet. Agents never set a price.",
  recordOwner: "business-management",
  primaryTeams: ["sales", "finance-admin"],
  workload: "standard",
  releaseState: 'planned',
  assistant: { roleId: "trades-quote-drafting-assist" },
  roles: [
    {
      roleId: "trades-quote-request-intake",
      teams: ["sales"],
    },
    {
      roleId: "trades-quote-drafting-assist",
      teams: ["sales"],
    },
    {
      roleId: "quote-follow-up",
      teams: ["sales"],
      duties: [
        {
          id: "quiet-quote-follow-up",
          trigger: {
            type: "schedule",
            every: "1d",
            at: "10:00",
          },
          task: "List quotes with no answer for a week and draft a short follow-up for each, for owner approval.",
          tools: ["estimates.list", "customer_messages.draft"],
        },
      ],
    },
  ],
  notes: [
    "Prices come from configured rate cards and owner approval, never from the model (issue 489 task 9).",
    "A quote.accepted event is not raised yet.",
  ],
};
