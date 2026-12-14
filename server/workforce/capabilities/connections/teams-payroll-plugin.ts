import type { PluginConnection } from '../types.ts';

/** Teams & Payroll Manager plugin: see docs/CAPABILITY_PACKS.md. */
export const connection: PluginConnection = {
  id: "teams-payroll-plugin",
  version: '1.0.0',
  name: "Teams & Payroll Manager plugin",
  description:
    "The Teams & Payroll Manager WordPress plugin from the Titan Zero catalogue. It brings the Teams & Payroll capability pack.",
  target: { kind: "wordpress_plugin", slug: "titan-zero-teams-payroll-manager" },
  capabilities: ["teams-payroll"],
  releaseState: 'planned',
  notes: [
    "Planned on the website catalogue. The plugin slug is a guess until the plugin exists (issue 489 task 1).",
  ],
};
