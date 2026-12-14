import type { PluginConnection } from '../types.ts';

/** Supercharged workspace: see docs/CAPABILITY_PACKS.md. */
export const connection: PluginConnection = {
  id: "supercharged",
  version: '1.0.0',
  name: "Supercharged workspace",
  description:
    "The one Supercharged business app at titanzero.pro. It brings all nine capability packs, so the Assistant and all five teams can work across the business.",
  target: { kind: "app", appId: "supercharged" },
  capabilities: [
    "workspace-customers",
    "scheduling-enquiries",
    "quotes-pricing",
    "invoices-payments",
    "jobs-operations",
    "marketing-promotions",
    "social-media",
    "teams-payroll",
    "finance",
  ],
  releaseState: 'planned',
  notes: [
    "Unified workspace direction from issues 614 and 615: Sorted, Scheduled and Skilled become modules of this app, so they have no connections of their own.",
  ],
};
