import type { PluginConnection } from '../types.ts';

/** Quotes & Pricing Manager plugin: see docs/CAPABILITY_PACKS.md. */
export const connection: PluginConnection = {
  id: "quotes-pricing-plugin",
  version: '1.0.0',
  name: "Quotes & Pricing Manager plugin",
  description:
    "The Quotes & Pricing Manager WordPress plugin from the Titan Zero catalogue. It brings the Quotes & Pricing capability pack.",
  target: { kind: "wordpress_plugin", slug: "titan-zero-quotes-pricing-manager" },
  capabilities: ["quotes-pricing"],
  releaseState: 'planned',
  notes: [
    "Planned on the website catalogue. The plugin slug is a guess until the plugin exists (issue 489 task 1).",
  ],
};
