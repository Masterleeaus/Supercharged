import { snapshotPlainData } from "./plain-data.ts";

export type ParityCase = { id: string; inputDigest: string; referenceMatches: boolean; candidateMatches: boolean; parity: boolean };
export type ParityReport = { status: "invalid" | "match" | "mismatch"; errors: string[]; cases: ParityCase[]; referenceDigest: string | null; candidateDigest: string | null; activationAllowed: false };
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const digest = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const identifier = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(v);
const exact = (v: Record<string,unknown>, keys: string[]) => Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
function equal(a: unknown,b: unknown): boolean {
  if(Object.is(a,b)) return true;
  if(Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length===b.length && a.every((v,i)=>equal(v,b[i]));
  if(!record(a)||!record(b)) return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
}
/** Compare supplied observations against an independently supplied expected result.
 * Digests are caller evidence references, not verified provenance. No donor execution,
 * output values, runtime authorization or automatic promotion is performed here.
 */
export function compareParityEvidence(input: unknown): ParityReport {
  const invalid=(error:string):ParityReport=>({status:"invalid",errors:[error],cases:[],referenceDigest:null,candidateDigest:null,activationAllowed:false});
  const snap=snapshotPlainData(input);
  if(!snap.ok||!record(snap.value)) return invalid("suite.shape");
  const v=snap.value;
  if(!exact(v,["schemaVersion","referenceDigest","candidateDigest","fixtures"])||v.schemaVersion!==1||!digest(v.referenceDigest)||!digest(v.candidateDigest)||!Array.isArray(v.fixtures)||v.fixtures.length===0||v.fixtures.length>1000) return invalid("suite.shape");
  const cases:ParityCase[]=[], seen=new Set<string>();
  for(const f of v.fixtures) {
    if(!record(f)||!exact(f,["id","inputDigest","expected","reference","candidate"])||!identifier(f.id)||!digest(f.inputDigest)||seen.has(f.id)) return invalid("fixture.shape");
    seen.add(f.id);
    cases.push({id:f.id,inputDigest:f.inputDigest,referenceMatches:equal(f.reference,f.expected),candidateMatches:equal(f.candidate,f.expected),parity:equal(f.reference,f.candidate)});
  }
  cases.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const match=cases.every(c=>c.referenceMatches&&c.candidateMatches&&c.parity);
  return {status:match?"match":"mismatch",errors:[],cases,referenceDigest:v.referenceDigest,candidateDigest:v.candidateDigest,activationAllowed:false};
}
