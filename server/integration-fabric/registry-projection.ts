import { snapshotPlainData } from "./plain-data.ts";

// Development registry metadata only; never infer executable authority from MERGED.
type Requirement = { id: string; version: string };
type Candidate = Requirement & { owner: string; state: "discovered" | "implemented"; dependencies: Requirement[] };
type RegistryReport = {
  snapshot: Candidate[]; blockers: string[]; collisions: { alias: string; ids: string[] }[];
  impacted: string[]; impactComplete: boolean; activationAllowed: false;
};
const idPattern = /^[a-z][a-z0-9_.-]{0,127}$/;
const id = (v: unknown): v is string => typeof v === "string" && idPattern.test(v);
const version = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 128 && v.trim() === v;
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const normal = (v: string) => v.trim().toLowerCase().replace(/\s+/g," ");

/** Read-only analysis of the supplied canonical registry snapshot. Explicit owner-reviewed
 * verification mapping is not established, so no projected row grants verified/activated state.
 * Missing dependency inventories make reverse impact incomplete, never implicitly empty.
 */
export function analyseDevelopmentRegistry(input: unknown, changedId: unknown): RegistryReport {
  const report: RegistryReport = {snapshot:[],blockers:[],collisions:[],impacted:[],impactComplete:false,activationAllowed:false};
  const detached = snapshotPlainData(input);
  if (!detached.ok || !record(detached.value) || detached.value.schema_version !== 1 || !Array.isArray(detached.value.capabilities) || detached.value.capabilities.length > 1000) {
    report.blockers.push("registry.shape"); return report;
  }
  const ids = new Set<string>(), aliases = new Map<string, Set<string>>(), reverse = new Map<string, Set<string>>();
  const duplicate = new Set<string>();
  let complete = true, edges = 0;
  for (const row of detached.value.capabilities) {
    if (!record(row) || !id(row.id)) { report.blockers.push("row.invalid"); complete=false; continue; }
    const key = row.id;
    if (ids.has(key)) { duplicate.add(key); report.blockers.push("duplicate:"+key); complete=false; }
    ids.add(key);
    const names = [key];
    if (Array.isArray(row.aliases) && row.aliases.length<=1000 && row.aliases.every(x=>typeof x==="string" && x.trim() && x.length<=256)) names.push(...row.aliases as string[]);
    else { report.blockers.push("aliases:"+key); }
    for (const name of names) { const n=normal(name); const set=aliases.get(n)??new Set<string>(); set.add(key); aliases.set(n,set); }
    const deps: Requirement[]=[];
    let depsValid = Array.isArray(row.dependencies);
    if (Array.isArray(row.dependencies)) {
      edges+=row.dependencies.length;
      if(edges>10000) { report.blockers=["registry.edges"]; report.snapshot=[]; return report; }
      for (const dep of row.dependencies) {
        if (!record(dep) || !id(dep.id) || !version(dep.version)) { depsValid=false; continue; }
        deps.push({id:dep.id,version:dep.version});
        const set=reverse.get(dep.id)??new Set<string>(); set.add(key); reverse.set(dep.id,set);
      }
    }
    if (!depsValid) { report.blockers.push("dependencies:"+key); complete=false; }
    if (!version(row.version)) report.blockers.push("version:"+key);
    const owner = row.assigned_agent;
    if (typeof owner!=="string" || !owner.trim() || owner.length>256) report.blockers.push("owner:"+key);
    const state = row.lifecycle_state;
    if (state!=="DISCOVERED" && state!=="PREPARED" && state!=="IMPLEMENTED" && state!=="CONNECTED" && state!=="VERIFIED" && state!=="ACTIVATED") report.blockers.push("lifecycle:"+key);
    if (state==="VERIFIED" || state==="ACTIVATED") report.blockers.push("verification.mapping-required:"+key);
    if (depsValid && version(row.version) && typeof owner==="string" && owner.trim() && owner.length<=256 && (state==="DISCOVERED" || state==="PREPARED" || state==="IMPLEMENTED" || state==="CONNECTED")) {
      report.snapshot.push({id:key,version:row.version,owner,state:state==="DISCOVERED"||state==="PREPARED"?"discovered":"implemented",dependencies:deps});
    }
  }
  report.snapshot=report.snapshot.filter(x=>!duplicate.has(x.id)).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  for(const [alias, members] of aliases) if(members.size>1) report.collisions.push({alias,ids:[...members].sort()});
  report.collisions.sort((a,b)=>a.alias<b.alias?-1:a.alias>b.alias?1:0);
  for(const key of reverse.keys()) if(!ids.has(key)) {report.blockers.push("dependency.missing:"+key); complete=false;}
  if(!id(changedId) || !ids.has(changedId)) report.blockers.push("impact.target");
  else {
    const seen=new Set<string>([changedId]), queue=[changedId];
    for(let i=0;i<queue.length;i++) for(const next of reverse.get(queue[i])??[]) if(!seen.has(next)){seen.add(next);queue.push(next);}
    report.impacted=queue.slice(1).sort(); report.impactComplete=complete;
  }
  report.blockers=[...new Set(report.blockers)].sort();
  return report;
}
