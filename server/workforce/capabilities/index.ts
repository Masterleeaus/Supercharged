/**
 * The AI workforce: five functional Agent Teams, nine reusable capability packs, and plugin connections that let
 * any WordPress plugin, app or connector switch on the Assistant or one or more teams (issue 489).
 * Guide: docs/CAPABILITY_PACKS.md. Connect a plugin: node scripts/new-plugin-connection.mjs.
 *
 * tool-status.ts is not re-exported here because it loads every tool handler. Import it directly at start-up.
 */
export * from './types.ts';
export * from './validate.ts';
export * from './registry.ts';
export * from './assign.ts';
export * from './proactive.ts';
export * from './context.ts';
export { CAPABILITY_PACKS } from './packs/index.ts';
export { FUNCTIONAL_TEAMS } from './teams/index.ts';
export { PLUGIN_CONNECTIONS } from './connections/index.ts';
