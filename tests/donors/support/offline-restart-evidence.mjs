// #893 isolated evidence contract. The context and receipt are detached reads
// from canonical authorities, not client assertions or authentication. No I/O.
const LIMIT = 2147483647;
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v);
const integer = (v, max = LIMIT) => Number.isSafeInteger(v) && v >= 0 && v <= max;
const digest = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const scope = ['company','actor','device','operation','assignment','effectKey','inputDigest','assignmentRevision'];
const checkpointKeys = [...scope,'schema','version','generation','phase','observedAt'];
const phases = ['prepared','dispatching','reconcile','completed','rejected'];
function record(v, keys) {
  if (!v || Object.getPrototypeOf(v) !== Object.prototype) return false;
  const d = Object.getOwnPropertyDescriptors(v);
  return Reflect.ownKeys(d).length === keys.length && keys.every(k => d[k]?.enumerable && Object.hasOwn(d[k],'value'));
}
const hold = reason => ({kind:'hold',reason,requiresFreshAuthorization:true});
const review = reason => ({kind:'reconcile',reason,requiresFreshAuthorization:true});
function identity(v) {return JSON.stringify(scope.map(k=>v[k]));}
export function classifyRestart(context, checkpoint, receipt = null) {
  if (!record(context,[...scope,'version','generation','phase','authorization','asOf']) ||
      !scope.slice(0,6).every(k=>id(context[k])) || !digest(context.inputDigest) ||
      !integer(context.assignmentRevision) || context.assignmentRevision===0 || !integer(context.version) ||
      !integer(context.generation) || !phases.includes(context.phase) || !integer(context.asOf,Number.MAX_SAFE_INTEGER)) return hold('invalid-context');
  if (context.authorization!=='permitted') return hold('permission-unavailable');
  if (!record(checkpoint,checkpointKeys) || checkpoint.schema!==1 ||
      !integer(checkpoint.observedAt,Number.MAX_SAFE_INTEGER) || checkpoint.observedAt>context.asOf ||
      !integer(checkpoint.version) || !integer(checkpoint.generation) || !phases.includes(checkpoint.phase)) return hold('invalid-checkpoint');
  if (scope.some(k=>checkpoint[k]!==context[k])) return hold('scope-or-revision-conflict');
  if (checkpoint.version!==context.version || checkpoint.generation!==context.generation || checkpoint.phase!==context.phase) return hold('stale-or-conflicting-state');
  if (receipt!==null) {
    if (!record(receipt,[...scope,'generation','receiptId','outcome','recordedAt']) ||
        scope.some(k=>receipt[k]!==context[k]) || receipt.generation!==context.generation || !id(receipt.receiptId) ||
        !['committed','not-applied','unknown'].includes(receipt.outcome) || !integer(receipt.recordedAt,Number.MAX_SAFE_INTEGER) || receipt.recordedAt>context.asOf) return hold('invalid-canonical-receipt');
    if (context.phase==='prepared' || (context.phase==='completed'&&receipt.outcome!=='committed') ||
        (context.phase==='rejected'&&receipt.outcome!=='not-applied')) return hold('contradictory-receipt-state');
    if (receipt.outcome==='committed') return {kind:'committed-evidence',receiptId:receipt.receiptId,requiresFreshAuthorization:true};
    if (receipt.outcome==='not-applied') return review('confirmed-not-applied-review');
    return review('unknown-effect');
  }
  if (context.phase!=='prepared') return review('authoritative-receipt-required');
  if (context.generation===LIMIT || context.version===LIMIT) return hold('fence-exhausted');
  // Proposed CAS reservation only. Neither the fence nor this result authorizes dispatch.
  return {kind:'claim-proposal',expected:{identity:identity(context),version:context.version,generation:context.generation,phase:'prepared'},
    next:{version:context.version+1,generation:context.generation+1},requiresFreshAuthorization:true};
}
