import { snapshotPlainData } from "./plain-data.ts";
// F03: pure preparation analysis, not a registry or runtime authority.
export type Requirement = { id: string; version: string };
export type CapabilitySnapshotEntry = Requirement & {
  owner: string;
  state: "declared" | "discovered" | "implemented" | "verified" | "activated";
  dependencies: readonly Requirement[];
};
export type DependencyReport = {
  valid: boolean; order: string[]; errors: string[]; activationAllowed: false;
};
const idPattern = /^[a-z][a-z0-9_.-]{0,127}$/;
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
function requirement(x: unknown): x is Requirement {
  if (!x || typeof x !== "object") return false;
  const v = x as Requirement;
  return typeof v.id === "string" && idPattern.test(v.id) &&
    typeof v.version === "string" && v.version.length > 0 && v.version.length <= 128 && v.version.trim() === v.version;
}
/** Input must be a detached canonical snapshot; this function neither reads nor updates a registry. */
export function resolveDependencies(roots: readonly Requirement[], snapshot: readonly CapabilitySnapshotEntry[]): DependencyReport {
  const errors = new Set<string>();
  const order: string[] = [];
  const finish = (): DependencyReport => ({valid:errors.size===0,order:errors.size ? [] : order,errors:[...errors].sort(compare),activationAllowed:false});
  if (!Array.isArray(roots) || !Array.isArray(snapshot) || roots.length > 1000 || snapshot.length > 1000) {
    errors.add("graph.bounds"); return finish();
  }
  const detached = snapshotPlainData({roots,snapshot});
  if (!detached.ok) { errors.add("graph.input"); return finish(); }
  const data = detached.value as {roots:readonly Requirement[];snapshot:readonly CapabilitySnapshotEntry[]};
  roots=data.roots; snapshot=data.snapshot;
  const nodes = new Map<string, CapabilitySnapshotEntry>();
  let edges = roots.length;
  for (const item of snapshot as readonly CapabilitySnapshotEntry[]) {
    if (!requirement(item) || typeof item.owner !== "string" || !item.owner.trim() ||
        !["declared","discovered","implemented","verified","activated"].includes(item.state) ||
        !Array.isArray(item.dependencies)) { errors.add("snapshot.invalid"); continue; }
    edges += item.dependencies.length;
    if (edges > 10000) { errors.add("graph.bounds"); return finish(); }
    if (nodes.has(item.id)) errors.add("duplicate:"+item.id);
    else nodes.set(item.id,item);
    for (const dep of item.dependencies) if (!requirement(dep)) errors.add("dependency.invalid:"+item.id);
  }
  for (const root of roots) if (!requirement(root)) errors.add("root.invalid");
  if (errors.size) return finish();
  const active = new Set<string>(), done = new Set<string>();
  const sorted = (items: readonly Requirement[]) => [...items].sort((a,b)=>compare(a.id,b.id)||compare(a.version,b.version));
  function visit(req: Requirement): void {
    const node = nodes.get(req.id);
    if (!node) { errors.add("missing:"+req.id); return; }
    if (node.version !== req.version) { errors.add("version:"+req.id+":"+req.version); return; }
    if (node.state !== "verified" && node.state !== "activated") { errors.add("unverified:"+req.id); return; }
    if (active.has(req.id)) { errors.add("cycle:"+req.id); return; }
    if (done.has(req.id)) return;
    active.add(req.id);
    for (const dep of sorted(node.dependencies)) visit(dep);
    active.delete(req.id); done.add(req.id); order.push(req.id);
  }
  for (const root of sorted(roots)) visit(root);
  return finish();
}
