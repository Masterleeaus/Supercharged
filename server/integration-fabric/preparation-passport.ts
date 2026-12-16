import { snapshotPlainData } from "./plain-data.ts";
import { types } from "node:util";
import { createHash } from "node:crypto";
// Offline candidate evidence only. Never authorizes installation or execution.
export type PreparationPassport = {
  schemaVersion: 1;
  capabilityId: string;
  source: { locator: string; version: string; sha256: string };
  license: { identifier: string; evidence: string };
  dependencies: { name: string; version: string; evidence: string }[];
  permissions: string[];
  pathway: "native" | "php" | "python" | "rust" | "mixed";
};
const token = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const digest = /^[a-f0-9]{64}$/;
function record(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function exact(v: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k));
}
function bounded(v: unknown): v is string {
  return typeof v === "string" && v.length <= 2048 && v.trim().length > 0 && !Array.from(v).some(ch => { const code = ch.charCodeAt(0); return code < 32 || code === 127; });
}
function validateSnapshot(input: unknown): { valid: boolean; errors: string[]; activationAllowed: false } {
  const errors: string[] = [];
  if (!record(input) || !exact(input, ["schemaVersion","capabilityId","source","license","dependencies","permissions","pathway"])) {
    return {valid:false,errors:["passport.shape"],activationAllowed:false};
  }
  if (input.schemaVersion !== 1) errors.push("passport.version");
  if (!bounded(input.capabilityId) || !token.test(input.capabilityId)) errors.push("capability.id");
  const s = input.source;
  if (!record(s) || !exact(s,["locator","version","sha256"]) || !bounded(s.locator) || !bounded(s.version) || typeof s.sha256 !== "string" || !digest.test(s.sha256)) errors.push("source.provenance");
  const l = input.license;
  if (!record(l) || !exact(l,["identifier","evidence"]) || !bounded(l.identifier) || !bounded(l.evidence) || /^(unknown|none|noassertion)$/i.test(l.identifier.trim())) errors.push("license.evidence");
  const d = input.dependencies;
  if (!Array.isArray(d) || d.length > 1000) errors.push("dependencies.shape");
  else {
    const seen = new Set<string>();
    for (const item of d) {
      if (!record(item) || !exact(item,["name","version","evidence"]) || !bounded(item.name) || !bounded(item.version) || !bounded(item.evidence)) {errors.push("dependency.evidence"); continue;}
      if (seen.has(item.name)) errors.push("dependency.duplicate");
      seen.add(item.name);
    }
  }
  const p = input.permissions;
  if (!Array.isArray(p) || p.length > 256 || Array.from(p).some(x => !bounded(x) || !token.test(x)) || new Set(p).size !== p.length) errors.push("permissions.shape");
  if (!["native","php","python","rust","mixed"].some(x => x === input.pathway)) errors.push("pathway.invalid");
  return {valid:errors.length===0,errors,activationAllowed:false};
}

export function validatePreparationPassport(input: unknown): { valid: boolean; errors: string[]; activationAllowed: false } {
  const snapshot = snapshotPlainData(input);
  return snapshot.ok ? validateSnapshot(snapshot.value) : {valid:false,errors:["passport.shape"],activationAllowed:false};
}

/** Verify supplied bytes only; no filesystem, network, installation or execution. */
export function verifyPreparationSource(input: unknown, bytes: unknown): { valid: boolean; errors: string[]; activationAllowed: false } {
  const snapshot = snapshotPlainData(input);
  if (!snapshot.ok) return {valid:false,errors:["passport.shape"],activationAllowed:false};
  const validation = validateSnapshot(snapshot.value);
  if (!validation.valid) return validation;
  if (!types.isUint8Array(bytes)) return {valid:false,errors:["source.bytes"],activationAllowed:false};
  const expected = (snapshot.value as PreparationPassport).source.sha256;
  let source: Uint8Array;
  try {
    // Shared memory can change while copying; require an ordinary backing buffer.
    // Use the intrinsic getter, not a caller-defined buffer property.
    const getBuffer = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), "buffer")?.get;
    if (!getBuffer || !types.isArrayBuffer(getBuffer.call(bytes))) {
      return {valid:false,errors:["source.bytes"],activationAllowed:false};
    }
    source = new Uint8Array(bytes);
  } catch {
    return {valid:false,errors:["source.bytes"],activationAllowed:false};
  }
  const actual = createHash("sha256").update(source).digest("hex");
  return actual === expected ? validation : {valid:false,errors:["source.digestMismatch"],activationAllowed:false};
}
