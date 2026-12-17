/** #722: explicit automatic consent is the native immutable trigger, not a parallel task or setting. */
import {getTemplate} from './templates.ts';
import {canonicalJson} from '../runtime/idempotency.ts';
import {validateSmartTask} from './validate.ts';
import type {SmartTaskDefinition} from './types.ts';
export type CompletionMode='manual'|'automatic';
const versionPattern=/^1\.0\.(0|[1-9][0-9]{0,8})$/;
export function completionDefinition(version:string,mode:CompletionMode):SmartTaskDefinition{
 const template=getTemplate('job-completion');
 if(!template||!versionPattern.test(version)||!['manual','automatic'].includes(mode)||(version==='1.0.0'&&mode!=='manual'))throw Error('Invalid completion mode');
 const definition:SmartTaskDefinition={...structuredClone(template),version,trigger:mode==='automatic'?{type:'schedule',every:'15m'}:{type:'manual'}};
 if(!validateSmartTask(definition).ok)throw Error('Invalid completion definition');
 return definition;
}
export function completionMode(definition:SmartTaskDefinition):CompletionMode|null{
 try{
  const mode=definition.trigger.type==='schedule'?'automatic':'manual';
  return canonicalJson(definition)===canonicalJson(completionDefinition(definition.version,mode))?mode:null;
 }catch{return null;}
}
export function nextCompletionVersion(version:string):string{
 if(!versionPattern.test(version))throw Error('Invalid completion version');
 const patch=Number(version.split('.')[2])+1;
 if(patch>999999999)throw Error('Completion version limit reached');
 return '1.0.'+patch;
}
