import type { PluginConnection } from '../types.ts';

/** Jobs & Operations Manager plugin: see docs/CAPABILITY_PACKS.md. */
export const connection: PluginConnection = {
  id: "jobs-operations-plugin",
  version: '1.0.0',
  name: "Jobs & Operations Manager plugin",
  description:
    "The Jobs & Operations Manager WordPress plugin from the Titan Zero catalogue. It brings the Jobs & Operations capability pack.",
  target: { kind: "wordpress_plugin", slug: "titan-zero-jobs-operations-manager" },
  capabilities: ["jobs-operations"],
  releaseState: 'planned',
  notes: [
    "Planned on the website catalogue. The plugin slug is a guess until the plugin exists (issue 489 task 1).",
  ],
};
