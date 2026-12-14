import type { PluginConnection } from '../types.ts';

/** Marketing & Promotions Manager plugin: see docs/CAPABILITY_PACKS.md. */
export const connection: PluginConnection = {
  id: "marketing-promotions-plugin",
  version: '1.0.0',
  name: "Marketing & Promotions Manager plugin",
  description:
    "The Marketing & Promotions Manager WordPress plugin from the Titan Zero catalogue. It brings the Marketing & Promotions capability pack.",
  target: { kind: "wordpress_plugin", slug: "titan-zero-marketing-promotions-manager" },
  capabilities: ["marketing-promotions"],
  releaseState: 'planned',
  notes: [
    "Planned on the website catalogue. The plugin slug is a guess until the plugin exists (issue 489 task 1).",
  ],
};
