/**
 * Capability packs: give any WordPress plugin, app or connector an AI Assistant or a proactive Agent Team.
 * Guide: docs/CAPABILITY_PACKS.md. Add a pack: node scripts/new-capability-pack.mjs.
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
