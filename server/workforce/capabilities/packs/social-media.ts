import type { CapabilityPack } from '../types.ts';

/** Social Media capability pack (issue 489). Roles live in server/workforce/catalogue/roles. Guide: docs/CAPABILITY_PACKS.md. */
export const pack: CapabilityPack = {
  id: "social-media",
  version: '2.0.0',
  name: "Social Media",
  description:
    "Social posts for the business: plan, draft and schedule posts for owner approval. No roles yet, because there is no social media connector or tool in this repository.",
  recordOwner: "supercharged",
  primaryTeams: ["growth"],
  workload: "heavy",
  releaseState: 'planned',
  roles: [],
  notes: [
    "Needs a social media connector and tools before any role can be added (issues 476 and 489 task 12).",
  ],
};
