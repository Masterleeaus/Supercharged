import type { PluginConnection } from '../types.ts';

/** Social Media Manager plugin: see docs/CAPABILITY_PACKS.md. */
export const connection: PluginConnection = {
  id: "social-media-plugin",
  version: '1.0.0',
  name: "Social Media Manager plugin",
  description:
    "The Social Media Manager WordPress plugin from the Titan Zero catalogue. It brings the Social Media capability pack.",
  target: { kind: "wordpress_plugin", slug: "titan-zero-social-media-manager" },
  capabilities: ["social-media"],
  releaseState: 'planned',
  notes: [
    "Planned on the website catalogue. The plugin slug is a guess until the plugin exists (issue 489 task 1).",
  ],
};
