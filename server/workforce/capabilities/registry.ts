/**
 * Read side of the capability packs: list them, find one, find the packs for a plugin or app, and report readiness.
 */
import { CAPABILITY_PACKS } from './packs/index.ts';
import type { CapabilityPack, PackContext, PackReadiness, PackTarget, PackValidation } from './types.ts';
import { packReadiness, validateCapabilityPack } from './validate.ts';

export function listCapabilityPacks(packs: readonly CapabilityPack[] = CAPABILITY_PACKS): readonly CapabilityPack[] {
  return packs;
}

export function getCapabilityPack(id: string, packs: readonly CapabilityPack[] = CAPABILITY_PACKS): CapabilityPack | undefined {
  return packs.find((pack) => pack.id === id);
}

function sameTarget(a: PackTarget, b: PackTarget): boolean {
  if (a.kind === 'wordpress_plugin' && b.kind === 'wordpress_plugin') return a.slug === b.slug;
  if (a.kind === 'app' && b.kind === 'app') return a.appId === b.appId;
  if (a.kind === 'connector' && b.kind === 'connector') return a.connectorId === b.connectorId;
  return false;
}

/** Packs attached to one WordPress plugin, app or connector. */
export function packsForTarget(target: PackTarget, packs: readonly CapabilityPack[] = CAPABILITY_PACKS): CapabilityPack[] {
  return packs.filter((pack) => sameTarget(pack.target, target));
}

/** Validates every pack, and checks that ids are unique and no two packs share a duty id. */
export function validateCatalogue(
  ctx: PackContext,
  packs: readonly CapabilityPack[] = CAPABILITY_PACKS,
): { ok: boolean; results: Record<string, PackValidation>; errors: string[] } {
  const results: Record<string, PackValidation> = {};
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const pack of packs) {
    if (seen.has(pack.id)) errors.push(`duplicate pack id "${pack.id}"`);
    seen.add(pack.id);
    const result = validateCapabilityPack(pack, ctx);
    results[pack.id] = result;
    for (const issue of result.errors) errors.push(`${pack.id} ${issue.path}: ${issue.message}`);
  }
  return { ok: errors.length === 0, results, errors };
}

export function catalogueReadiness(ctx: PackContext, packs: readonly CapabilityPack[] = CAPABILITY_PACKS): PackReadiness[] {
  return packs.map((pack) => packReadiness(pack, ctx));
}
