import type { CapabilityPack } from '../types.ts';

/** Quotes & Pricing: see docs/CAPABILITY_PACKS.md. Roles live in server/workforce/catalogue/roles. */
export const pack: CapabilityPack = {
  id: "quotes-pricing",
  version: '1.0.0',
  name: "Quotes & Pricing",
  description:
    "AI for quotes: an Assistant that drafts estimates from captured requests, and a Team that follows up quotes that have gone quiet.",
  target: { kind: 'wordpress_plugin', slug: "titan-zero-quotes-pricing-manager" },
  workload: "standard",
  releaseState: 'planned',
  assistant: { roleId: "trades-quote-drafting-assist" },
  team: {
    coordinator: "trades-quote-request-intake",
    members: [
      { roleId: "trades-quote-drafting-assist" },
      {
        roleId: "quote-follow-up",
        duties: [
          {
            id: "quiet-quote-follow-up",
            trigger: { type: "schedule", every: "1d", at: "10:00" },
            task: "Find estimates sent over a week ago with no answer and draft a polite follow-up for a person to send.",
            tools: ["estimates.list", "customer_messages.draft"],
          },
        ],
      },
    ],
  },
  notes: [
    "Planned on the website catalogue (issue 489). A quote.accepted event is not raised yet.",
  ],
};
