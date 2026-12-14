import type { PluginConnection } from '../types.ts';

/** Titan Zero Front Desk: see docs/CAPABILITY_PACKS.md. */
export const connection: PluginConnection = {
  id: "front-desk",
  version: '1.0.0',
  name: "Titan Zero Front Desk",
  description:
    "The Front Desk WordPress plugin (Scheduling & Enquiries Manager). Local Free booking keeps working on its own; the hosted Assistant and teams are optional.",
  target: { kind: "wordpress_plugin", slug: "titan-zero-scheduling-enquiries-manager", contract: "tzfd-ai/1" },
  capabilities: ["scheduling-enquiries"],
  releaseState: 'planned',
  notes: [
    "Slug read from the Front Desk repository. Release gate is Front Desk issue 543; Free AI spend is Front Desk issue 542.",
  ],
};
