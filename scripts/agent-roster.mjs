import { randomUUID } from 'node:crypto';
export const TTL = 3 * 60 * 60 * 1000;
function path(p) {
  if (typeof p !== 'string' || !p || p.startsWith('/') || p.includes('\\') || p.split('/').some(x => !x || x === '.' || x === '..')) throw Error('Invalid relative path');
  return p;
}
export function overlaps(a,b) { return a === b || a.startsWith(b+'/') || b.startsWith(a+'/'); }
export function activeView(state, now=Date.now()) {
  return state.claims.filter(c=>c.status==='claimed' && Date.parse(c.expiresUtc)>now);
}
export function transition(state, action, now=Date.now()) {
  if(state.version!==1 || !Array.isArray(state.claims)) throw Error('Invalid roster');
  if(state.bootstrapPending) throw Error('Coordinator must reconcile existing claims first');
  const next=structuredClone(state);
  const claims=next.claims;
  if(action.type==='claim') {
    if(!action.session || !Number.isInteger(action.issue) || action.issue<1 || !action.slice || !action.branch || !Array.isArray(action.paths) || !action.paths.length) throw Error('Incomplete claim');
    const paths=action.paths.map(path);
    // Expired but unreleased claims remain quarantined until reviewed.
    if(claims.some(c=>c.status==='claimed' && ((c.issue===action.issue && c.slice===action.slice) || c.branch===action.branch || c.paths.some(a=>paths.some(b=>overlaps(a,b)))))) throw Error('Conflicting or quarantined claim');
    claims.push({id:randomUUID(),session:action.session,issue:action.issue,slice:action.slice,branch:action.branch,paths,startedUtc:new Date(now).toISOString(),expiresUtc:new Date(now+TTL).toISOString(),status:'claimed'});
  } else if(['renew','release'].includes(action.type)) {
    const c=claims.find(c=>c.id===action.id && c.session===action.session && c.status==='claimed');
    if(!c) throw Error('No matching owned claim');
    if(action.type==='renew') {
      if(Date.parse(c.expiresUtc)<=now) throw Error('Expired claim requires coordinator reconciliation');
      c.expiresUtc=new Date(now+TTL).toISOString();
    } else { if(!action.evidence) throw Error('Handoff evidence required'); c.status='released'; c.releasedUtc=new Date(now).toISOString(); c.evidence=action.evidence; }
  } else throw Error('Unknown operation');
  return next;
}
