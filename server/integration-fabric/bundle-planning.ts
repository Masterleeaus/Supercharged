import { snapshotPlainData } from "./plain-data.ts";
import { resolveDependencies, type Requirement, type CapabilitySnapshotEntry } from "./dependency-graph.ts";

export type Plan = { status: "candidate" | "blocked"; diagnostics: string[]; order: string[]; activationAllowed: false };
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k));
const token = (v: unknown): v is string => typeof v === "string" && /^[a-z][a-z0-9_.-]{0,127}$/.test(v);
const digest = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const blocked = (...diagnostics: string[]): Plan => ({status:"blocked",diagnostics,order:[],activationAllowed:false});

/** Resolve a whole package bundle using the existing graph; never execute or register it. */
export function planBundle(input: unknown): Plan {
  const snap=snapshotPlainData(input);
  if(!snap.ok || !record(snap.value) || !exact(snap.value,["roots","snapshot"]) || !Array.isArray(snap.value.roots) || !snap.value.roots.length || !Array.isArray(snap.value.snapshot)) return blocked("bundle.shape");
  const graph=resolveDependencies(snap.value.roots as Requirement[],snap.value.snapshot as CapabilitySnapshotEntry[]);
  if(!graph.valid) {
    const codes=new Set<string>();
    for(const e of graph.errors) {
      const category=e.split(":",1)[0];
      codes.add(["missing","version","unverified","cycle","duplicate","graph.bounds","graph.input","snapshot.invalid","dependency.invalid","root.invalid"].includes(category)?category:"graph.invalid");
    }
    return blocked(...[...codes].sort());
  }
  return {status:"candidate",diagnostics:["owner-review-required"],order:graph.order,activationAllowed:false};
}

type Contract = { capabilityId: string; scope: string; contractDigest: string; permissions: string[]; effect: "read-only" };
function contract(v: unknown): v is Contract {
  return record(v) && exact(v,["capabilityId","scope","contractDigest","permissions","effect"]) && token(v.capabilityId) && token(v.scope) && digest(v.contractDigest) && v.effect==="read-only" && Array.isArray(v.permissions) && v.permissions.length<=256 && v.permissions.every(token) && new Set(v.permissions).size===v.permissions.length;
}
/** Metadata compatibility only; shadow evidence and canonical owner approval remain mandatory.
 * Do not substitute effectful operations or infer compatibility from names/versions alone.
 */
export function planSubstitution(input: unknown): Plan {
  const snap=snapshotPlainData(input);
  if(!snap.ok || !record(snap.value) || !exact(snap.value,["reference","candidate"])) return blocked("substitution.shape");
  const {reference,candidate}=snap.value;
  if(!contract(reference)||!contract(candidate)) return blocked("substitution.contract");
  const errors:string[]=[];
  if(reference.capabilityId!==candidate.capabilityId) errors.push("capability.mismatch");
  if(reference.scope!==candidate.scope) errors.push("scope.mismatch");
  if(reference.contractDigest!==candidate.contractDigest) errors.push("contract.mismatch");
  const permissions=new Set(reference.permissions);
  if(candidate.permissions.length!==permissions.size||candidate.permissions.some(p=>!permissions.has(p))) errors.push("permissions.mismatch");
  if(errors.length) return blocked(...errors);
  return {status:"candidate",diagnostics:["shadow-evidence-required","owner-review-required"],order:[],activationAllowed:false};
}
