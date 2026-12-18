/**
 * #1089: request-sized limits, independent of funding and commercial quotas.
 * Only canonical server policy and verified exception receipts may enter this module.
 * No default field values, no client-selected scope, no authority grant or monthly spending cap.
 */
export type TokenScope = Readonly<{ companyId:string; runId:string; callId:string; domain:string; action:string; field:string }>;
export type TokenCeiling = Readonly<{ maxInputTokens:number; maxOutputTokens:number; maxTotalTokens:number }>;
export type RequestTokenPolicy = TokenCeiling & Readonly<{ revision:string }>;
export type TokenException = Readonly<{ scope:TokenScope; policyRevision:string; receiptId:string; reason:string; expiresAt:string; ceiling:TokenCeiling }>;
export type TokenPolicyResolver = (identity:Readonly<Pick<TokenScope,'companyId'|'runId'|'callId'>>) => Promise<RequestTokenPolicy|null>;
const id = (v:unknown):v is string => typeof v==='string' && /^[A-Za-z0-9._:-]{1,128}$/.test(v);
const integer = (v:unknown,min:number,max:number):v is number => typeof v==='number' && Number.isSafeInteger(v) && v>=min && v<=max;
export function validTokenCeiling(v:unknown):v is TokenCeiling {
  if(!v||typeof v!=='object')return false;
  const c=v as TokenCeiling;
  return integer(c.maxInputTokens,257,12256)&&integer(c.maxOutputTokens,1,2048)&&integer(c.maxTotalTokens,c.maxInputTokens+c.maxOutputTokens,28608);
}
const fields=['companyId','runId','callId','domain','action','field'] as const;
export function resolveFieldTokenPolicy(scope:TokenScope,registry:Readonly<Record<string,TokenCeiling>>,revision:string,exception:TokenException|null,now:Date):RequestTokenPolicy|null {
  if(!scope||!fields.every(k=>id(scope[k]))||!id(revision)||!(now instanceof Date)||!Number.isFinite(now.getTime()))return null;
  const key=JSON.stringify([scope.domain,scope.action,scope.field]);
  if(!registry||!Object.hasOwn(registry,key))return null;
  const baseline=registry[key];
  if(!validTokenCeiling(baseline))return null;
  let ceiling=baseline;
  if(exception!==null){
    // The canonical approval store must verify the receipt and live approver before supplying it.
    // These scope/expiry checks are additional, not a substitute for verification.
    if(!exception||!exception.scope||!fields.every(k=>exception.scope[k]===scope[k])||
      exception.policyRevision!==revision||!id(exception.receiptId)||typeof exception.reason!=='string'||!exception.reason.trim()||
      typeof exception.expiresAt!=='string'||!Number.isFinite(Date.parse(exception.expiresAt))||
      Date.parse(exception.expiresAt)<=now.getTime()||!validTokenCeiling(exception.ceiling))return null;
    ceiling=exception.ceiling;
  }
  return Object.freeze({maxInputTokens:ceiling.maxInputTokens,maxOutputTokens:ceiling.maxOutputTokens,maxTotalTokens:ceiling.maxTotalTokens,revision:exception?revision+':'+exception.receiptId:revision});
}
export function validRequestTokenPolicy(v:unknown):v is RequestTokenPolicy {
  return validTokenCeiling(v)&&typeof (v as RequestTokenPolicy).revision==='string'&&/^[A-Za-z0-9._:-]{1,257}$/.test((v as RequestTokenPolicy).revision);
}
/** Conservative UTF-8 byte count plus framing overhead, not a provider tokenizer. */
export function conservativeInputTokens(system:string,prompt:string):number {
  return new TextEncoder().encode(system).length+new TextEncoder().encode(prompt).length+256;
}
/** Keep required context intact; optional, already-ranked relevant fragments are added whole only if they fit. */
export function minimizeContext(system:string,required:readonly string[],optional:readonly string[],maxInputTokens:number):string|null {
  if(typeof system!=='string'||!Array.isArray(required)||!Array.isArray(optional)||
    ![...required,...optional].every(s=>typeof s==='string'&&s.trim().length>0)||!integer(maxInputTokens,257,12256))return null;
  let prompt=required.join('\n\n');
  if(!prompt.trim()||conservativeInputTokens(system,prompt)>maxInputTokens)return null;
  for(const fragment of optional){
    const candidate=prompt+'\n\n'+fragment;
    if(conservativeInputTokens(system,candidate)<=maxInputTokens)prompt=candidate;
  }
  return prompt;
}
