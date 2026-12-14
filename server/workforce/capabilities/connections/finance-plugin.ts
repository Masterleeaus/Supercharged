import type { PluginConnection } from '../types.ts';

/** Finance Manager plugin: see docs/CAPABILITY_PACKS.md. */
export const connection: PluginConnection = {
  id: "finance-plugin",
  version: '1.0.0',
  name: "Finance Manager plugin",
  description:
    "The Finance Manager WordPress plugin from the Titan Zero catalogue. It brings the Finance capability pack.",
  target: { kind: "wordpress_plugin", slug: "titan-zero-finance-manager" },
  capabilities: ["finance"],
  releaseState: 'planned',
  notes: [
    "Planned on the website catalogue. The plugin slug is a guess until the plugin exists (issue 489 task 1).",
  ],
};
