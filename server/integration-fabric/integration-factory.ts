import { types } from "node:util";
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
export function prepareIntegrationCandidate(input: unknown): PreparationResult {
  const invalid = (): PreparationResult => ({status:"blocked",errors:["factory.shape"],dependencyOrder:[],activationAllowed:false});
  if (input === null || typeof input !== "object" || types.isProxy(input)) return invalid();
  const proto = Object.getPrototypeOf(input);
  if (proto !== Object.prototype && proto !== null) return invalid();
  const keys = ["passport","sourceBytes","capabilityRequirements","canonicalSnapshot"] as const;
  if (Reflect.ownKeys(input).length !== keys.length) return invalid();
  const fields: Record<string, unknown> = Object.create(null);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(input,key);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor,"value")) return invalid();
    fields[key] = descriptor.value;
  }
  // Do not serialize or copy the byte view here; F02 validates and copies it.
  const source = verifyPreparationSource(fields.passport, fields.sourceBytes);
  if (!source.valid) return {status:"blocked",errors:source.errors,dependencyOrder:[],activationAllowed:false};
  const graph = resolveDependencies(fields.capabilityRequirements as readonly Requirement[],fields.canonicalSnapshot as readonly CapabilitySnapshotEntry[]);
  if (!graph.valid) return {status:"blocked",errors:graph.errors,dependencyOrder:[],activationAllowed:false};
  return {status:"candidate",errors:[],dependencyOrder:graph.order,activationAllowed:false};
}
