import type { PluginConnection } from '../types.ts';

/** Sorted: see docs/CAPABILITY_PACKS.md. */
export const connection: PluginConnection = {
  id: "sorted",
  version: '1.0.0',
  name: "Sorted",
  description:
    "Sorted's customers, quotes, jobs, invoices and staff. Agents read and ask for changes through Sorted's own API; Sorted stays the record owner.",
  target: { kind: "app", appId: "sorted" },
  capabilities: [
    "workspace-customers",
    "quotes-pricing",
    "invoices-payments",
    "jobs-operations",
    "teams-payroll",
    "finance",
  ],
  releaseState: 'planned',
  notes: [
    "Sorted remains the authority for these records until migration acceptance (issue 614).",
  ],
};
