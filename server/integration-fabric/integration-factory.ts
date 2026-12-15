import { verifyPreparationSource } from "./preparation-passport.ts";
import { resolveDependencies, type Requirement, type CapabilitySnapshotEntry } from "./dependency-graph.ts";

export type PreparationResult = {
  status: "candidate" | "blocked";
  errors: string[];
  dependencyOrder: string[];
  activationAllowed: false;
};

/** Compose offline checks only. Package dependencies and canonical capability requirements
 * are separate inventories; the caller must supply the latter from its reviewed mapping.
 * No importer, registry mutation, executable manifest, install or activation is performed.
 */
export function prepareIntegrationCandidate(input: {
  passport: unknown;
  sourceBytes: unknown;
  capabilityRequirements: readonly Requirement[];
  canonicalSnapshot: readonly CapabilitySnapshotEntry[];
}): PreparationResult {
  const source = verifyPreparationSource(input.passport, input.sourceBytes);
  if (!source.valid) return {status:"blocked",errors:source.errors,dependencyOrder:[],activationAllowed:false};
  const graph = resolveDependencies(input.capabilityRequirements,input.canonicalSnapshot);
  if (!graph.valid) return {status:"blocked",errors:graph.errors,dependencyOrder:[],activationAllowed:false};
  return {status:"candidate",errors:[],dependencyOrder:graph.order,activationAllowed:false};
}
