import type { PluginConnection } from '../types.ts';

/** Workspace & Customers Manager plugin: see docs/CAPABILITY_PACKS.md. */
export const connection: PluginConnection = {
  id: "workspace-customers-plugin",
  version: '1.0.0',
  name: "Workspace & Customers Manager plugin",
  description:
    "The Workspace & Customers Manager WordPress plugin from the Titan Zero catalogue. It brings the Workspace & Customers capability pack.",
  target: { kind: "wordpress_plugin", slug: "titan-zero-workspace-customers-manager" },
  capabilities: ["workspace-customers"],
  releaseState: 'planned',
  notes: [
    "Planned on the website catalogue. The plugin slug is a guess until the plugin exists (issue 489 task 1).",
  ],
};
