import type { PluginConnection } from '../types.ts';

/** Invoices & Payments Manager plugin: see docs/CAPABILITY_PACKS.md. */
export const connection: PluginConnection = {
  id: "invoices-payments-plugin",
  version: '1.0.0',
  name: "Invoices & Payments Manager plugin",
  description:
    "The Invoices & Payments Manager WordPress plugin from the Titan Zero catalogue. It brings the Invoices & Payments capability pack.",
  target: { kind: "wordpress_plugin", slug: "titan-zero-invoices-payments-manager" },
  capabilities: ["invoices-payments"],
  releaseState: 'planned',
  notes: [
    "Planned on the website catalogue. The plugin slug is a guess until the plugin exists (issue 489 task 1).",
  ],
};
