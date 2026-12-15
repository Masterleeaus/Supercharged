import type { Express, RequestHandler, Response } from 'express';
import type { AuthRequest } from '../../middleware/auth';
import { getCompanyScope, CompanyScopeError } from '../../middleware/company-scope.ts';
import { createOverdueSettings, OverdueSettingsError, type OverdueSettingsDeps, type OverdueSettingsChange } from '../../workforce/smart-tasks/overdue-settings.ts';

export function registerOverdueSettingsRoutes(app:Express,deps:OverdueSettingsDeps & {authenticate:RequestHandler; enabled:()=>boolean}):void {
  const handle=(write:boolean):RequestHandler=>async(req:AuthRequest,res:Response)=>{
    res.setHeader('Cache-Control','no-store');
    const actor=req.userId;
    if(typeof actor!=='string'||!actor||req.user?.id!==actor){res.status(401).json({error:'Authentication required'});return;}
    try {
      const companyId=getCompanyScope(req);
      if(Object.keys(req.query).length||(!write&&req.body!==undefined&&(req.body===null||typeof req.body!=='object'||Array.isArray(req.body)||Object.keys(req.body).length))){
        res.status(400).json({error:'invalid_change'});return;
      }
      const settings=createOverdueSettings({companyId,actorUserId:actor},deps);
      const data=write?await settings.change(req.body as OverdueSettingsChange):await settings.get();
      // Report only this caller's rollout permission, not the allowlist.
      const rolloutEnabled=deps.enabled()===true&&await deps.authorize({companyId,ownerUserId:actor})===true;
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
  app.get('/api/desk/business/smart-tasks/overdue-invoice-check',deps.authenticate,handle(false));
  app.put('/api/desk/business/smart-tasks/overdue-invoice-check',deps.authenticate,handle(true));
}
