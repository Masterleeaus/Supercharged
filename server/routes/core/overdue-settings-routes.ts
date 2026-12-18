import type { Express, RequestHandler, Response } from 'express';
import { exactOverdueMinimum, inferOverdueMinimum, overdueDefinition } from '../../workforce/smart-tasks/overdue-configuration.ts';
import { matchExactIntent } from '../../intelligence/exact-intent-match.ts';
import { previewOutcomeSettings } from '../../workforce/smart-tasks/outcome-preview.ts';
import { getTenantJobCompletionSettings, changeTenantJobCompletionSettings, configureTenantJobCompletionMode, JobCompletionReviewError } from '../../workforce/smart-tasks/job-completion-runner.ts';
import type { AuthRequest } from '../../middleware/auth';
import { getCompanyScope, CompanyScopeError } from '../../middleware/company-scope.ts';
import { createOverdueSettings, OverdueSettingsError, type OverdueSettingsDeps, type OverdueSettingsChange } from '../../workforce/smart-tasks/overdue-settings.ts';
import { OVERDUE_REVIEW_SPEC, QUOTE_REVIEW_SPEC, type ReviewTaskSpec } from '../../workforce/smart-tasks/review-task-spec.ts';
import { reviewDefinition } from '../../workforce/smart-tasks/overdue-configuration.ts';

/** Live rollout and policy for the quote follow-up review, separate from overdue. */
export interface QuoteReviewRouteDeps { enabled:()=>boolean; authorize:OverdueSettingsDeps['authorize']; }

export function registerOverdueSettingsRoutes(app:Express,deps:OverdueSettingsDeps & {authenticate:RequestHandler; enabled:()=>boolean; setupModelEnv?:Record<string,string|undefined>; setupModelFetch?:typeof fetch;completionAvailable?:(companyId:string)=>boolean;quote?:QuoteReviewRouteDeps}):void {
  const reviewHandler=(spec:ReviewTaskSpec,policy:{enabled:()=>boolean;authorize:OverdueSettingsDeps['authorize']})=>(mode:'read'|'write'|'preview'|'history'|'configure'|'versions'|'restore'):RequestHandler=>async(req:AuthRequest,res:Response)=>{
    res.setHeader('Cache-Control','no-store');
    const actor=req.userId;
    if(typeof actor!=='string'||!actor||req.user?.id!==actor){res.status(401).json({error:'Authentication required'});return;}
    try {
      const companyId=getCompanyScope(req);
      if(Object.keys(req.query).length||((mode==='read'||mode==='history'||mode==='versions')&&req.body!==undefined&&(req.body===null||typeof req.body!=='object'||Array.isArray(req.body)||Object.keys(req.body).length))){
        res.status(400).json({error:'invalid_change'});return;
      }
      const settings=createOverdueSettings({companyId,actorUserId:actor},{...deps,authorize:policy.authorize},spec);
      if(mode==='versions'){res.json({data:{companyId,taskId:spec.taskId,...await settings.versions()}});return;}
      if(mode==='history'){
        res.json({data:{companyId,taskId:spec.taskId,runs:await settings.history()}});return;
      }
      const data=mode==='write'?await settings.change(req.body as OverdueSettingsChange):mode==='configure'?await settings.configure(req.body):mode==='restore'?await settings.restore(req.body):await settings.get();
      // Report only this caller's rollout permission, not the allowlist.
      const rolloutEnabled=policy.enabled()===true&&await policy.authorize({companyId,ownerUserId:actor})===true;
      if(mode==='preview'&&spec!==OVERDUE_REVIEW_SPEC){
        // Quote follow-up has no free-text setup; preview only describes the stored definition.
        if(req.body!==undefined&&(req.body===null||typeof req.body!=='object'||Array.isArray(req.body)||Object.keys(req.body).length)){
          res.status(400).json({error:'invalid_request'});return;
        }
        const preview=previewOutcomeSettings(reviewDefinition(spec,data.version??'1.0.0',data.minimumCount));
        res.json({data:{companyId,kind:'matched',settings:{...data,companyId,rolloutEnabled},
          objective:preview.objective,steps:preview.steps.map(step=>({description:step.description,approvalRequired:step.approvalRequired})),
          requiresConfirmation:true}});return;
      }
      if(mode==='preview'){
        const input:unknown=req.body;
        if(!input||typeof input!=='object'||Array.isArray(input)||Object.getPrototypeOf(input)!==Object.prototype||
           Reflect.ownKeys(input).length!==1||!Object.hasOwn(input,'text')||
           typeof (input as {text?:unknown}).text!=='string'){
          res.status(400).json({error:'invalid_request'});return;
        }
        const match=matchExactIntent((input as {text:string}).text,[{
          name:'overdue-invoice-check',
          aliases:['check overdue invoices','check invoices every morning','review overdue invoices','remind me about overdue invoices','overdue invoice check']
        }]);
        if(match.kind==='invalid'){res.status(400).json({error:'invalid_request'});return;}
        if(match.kind!=='matched'){
          const text=(input as {text:string}).text;
          const exact=exactOverdueMinimum(text);
          const minimumCount=exact??await inferOverdueMinimum(deps.pool,companyId,actor,text,deps.setupModelEnv,deps.setupModelFetch);
          // Inference is not authority. Re-read live scope after provider work.
          const fresh=await settings.get();
          if(minimumCount===null){res.json({data:{companyId,kind:'unsupported'}});return;}
          const proposed=overdueDefinition('1.0.1',minimumCount);
          const preview=previewOutcomeSettings(proposed);
          res.json({data:{companyId,kind:'custom',minimumCount,source:exact===null?'model':'deterministic',
            settings:{...fresh,companyId,rolloutEnabled},objective:preview.objective,
            steps:preview.steps.map(step=>({description:step.description,approvalRequired:step.approvalRequired})),requiresConfirmation:true}});return;
        }
        const template=overdueDefinition(data.version??'1.0.0',data.minimumCount);
        if(!template){res.status(503).json({error:'Smart Task preview unavailable'});return;}
        // Descriptions come from the canonical definition. This preview makes no
        // readiness assertion, model invocation, persistence or activation.
        const preview=previewOutcomeSettings(template);
        res.json({data:{companyId,kind:'matched',settings:{...data,companyId,rolloutEnabled},
          objective:preview.objective,steps:preview.steps.map(step=>({description:step.description,approvalRequired:step.approvalRequired})),
          requiresConfirmation:true}});return;
      }
      res.json({data:{...data,companyId,rolloutEnabled}});
    }catch(error){
      if(error instanceof CompanyScopeError){res.status(403).json({error:'Company scope required'});return;}
      if(error instanceof OverdueSettingsError){
        const status=error.code==='forbidden'?403:
          error.code==='invalid_change'||error.code==='invalid_scope'?400:
          ['conflict','activation_requires_pause','unsupported_definition'].includes(error.code)?409:503;
        res.status(status).json({error:error.code});return;
      }
      res.status(503).json({error:'Smart Task settings unavailable'});
    }
  };
  const handle=reviewHandler(OVERDUE_REVIEW_SPEC,{enabled:deps.enabled,authorize:deps.authorize});
  app.get('/api/desk/business/smart-tasks/overdue-invoice-check',deps.authenticate,handle('read'));
  app.put('/api/desk/business/smart-tasks/overdue-invoice-check',deps.authenticate,handle('write'));
  app.post('/api/desk/business/smart-tasks/overdue-invoice-check/preview',deps.authenticate,handle('preview'));
  app.get('/api/desk/business/smart-tasks/overdue-invoice-check/history',deps.authenticate,handle('history'));
  app.put('/api/desk/business/smart-tasks/overdue-invoice-check/configuration',deps.authenticate,handle('configure'));
  app.get('/api/desk/business/smart-tasks/overdue-invoice-check/versions',deps.authenticate,handle('versions'));
  app.put('/api/desk/business/smart-tasks/overdue-invoice-check/versions',deps.authenticate,handle('restore'));
  // Without trusted quote policy the quote routes still answer, but every activation is forbidden.
  const quote=reviewHandler(QUOTE_REVIEW_SPEC,deps.quote??{enabled:()=>false,authorize:async()=>false});
  app.get('/api/desk/business/smart-tasks/quote-follow-up',deps.authenticate,quote('read'));
  app.put('/api/desk/business/smart-tasks/quote-follow-up',deps.authenticate,quote('write'));
  app.post('/api/desk/business/smart-tasks/quote-follow-up/preview',deps.authenticate,quote('preview'));
  app.get('/api/desk/business/smart-tasks/quote-follow-up/history',deps.authenticate,quote('history'));
  app.put('/api/desk/business/smart-tasks/quote-follow-up/configuration',deps.authenticate,quote('configure'));
  app.get('/api/desk/business/smart-tasks/quote-follow-up/versions',deps.authenticate,quote('versions'));
  app.put('/api/desk/business/smart-tasks/quote-follow-up/versions',deps.authenticate,quote('restore'));
  const completion=(write:boolean,configure=false):RequestHandler=>async(req:AuthRequest,res:Response)=>{
    res.setHeader('Cache-Control','no-store');
    const actor=req.userId;
    if(typeof actor!=='string'||!actor||req.user?.id!==actor){res.status(401).json({error:'Authentication required'});return;}
    try{
      const companyId=getCompanyScope(req);
      if(Object.keys(req.query).length||(!write&&req.body!==undefined&&(req.body===null||typeof req.body!=='object'||Array.isArray(req.body)||Object.keys(req.body).length))){
        res.status(400).json({error:'invalid_change'});return;
      }
      const scope={companyId,actorUserId:actor};
      const available=()=>deps.completionAvailable?.(companyId)===true;
      const data=configure?await configureTenantJobCompletionMode(deps.pool,scope,req.body,available):write?await changeTenantJobCompletionSettings(deps.pool,scope,req.body,available):await getTenantJobCompletionSettings(deps.pool,scope);
      res.json({data:{...data,automaticAvailable:available()}});
    }catch(error){
      if(error instanceof CompanyScopeError){res.status(403).json({error:'Company scope required'});return;}
      if(error instanceof JobCompletionReviewError){res.status(error.code==='forbidden'?403:error.code==='conflict'?409:400).json({error:error.code});return;}
      res.status(503).json({error:'Job Completion settings unavailable'});
    }
  };
  app.get('/api/desk/business/smart-tasks/job-completion',deps.authenticate,completion(false));
  app.put('/api/desk/business/smart-tasks/job-completion',deps.authenticate,completion(true));
  app.put('/api/desk/business/smart-tasks/job-completion/mode',deps.authenticate,completion(true,true));
}
