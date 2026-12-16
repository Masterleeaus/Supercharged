import type {Express,RequestHandler} from "express";
import {z} from "zod";
import {pool} from "../../db";
import {authenticateToken} from "../../middleware/auth";
import {withTenant} from "../../infrastructure/database/tenant-context";
import {logger} from "../../utils/logger";
import {evaluateAuthority,HUMAN_ACTOR} from "../../modules/approvals/authority-ladder";
import {businessHandler,BusinessHttpError} from "../../modules/business/business-http.mjs";
import {listOfflineVisits,readOfflineVisit,completeOfflineVisit} from "../../modules/business/offline-visit-completion.mjs";

const params=z.object({jobId:z.string().uuid(),visitId:z.string().uuid()}).strict();
const body=z.object({assignedUserId:z.string().uuid(),revision:z.string().regex(/^\d{1,15}\.\d{6}$/),note:z.string().trim().min(1).max(4000)}).strict();
const empty=z.object({}).strict();
function parse<T>(schema:z.ZodType<T>,value:unknown):T{
 const checked=schema.safeParse(value);
 if(!checked.success)throw new BusinessHttpError(400,"Invalid offline completion request");
 return checked.data;
}
export function registerOfflineVisitRoutes(app:Express):void{
 // Explicit release gate: no field routes mount in the default MVP deployment.
 if(process.env.OFFLINE_FIELD_OPERATIONS_ENABLED!=="true")return;
 const prefix="/api/desk/business/offline-visits";
 const transact=(companyId,work)=>withTenant(pool,companyId,work);
 const log=error=>logger.error("[Offline visit] request failed",error);
 const noStore:RequestHandler=(_req,res,next)=>{res.setHeader("Cache-Control","no-store");next();};
 const get=(path,read,run)=>app.get(prefix+path,noStore,authenticateToken as RequestHandler,businessHandler({transact,parse:read,run,log}) as RequestHandler);
 get("",req=>parse(empty,req.query),(c,co)=>listOfflineVisits(c,co));
 get("/:jobId/:visitId",req=>({...parse(params,req.params),...parse(empty,req.query)}),(c,co,i)=>readOfflineVisit(c,co,i.jobId,i.visitId));
 app.post(prefix+"/:jobId/:visitId/complete",noStore,authenticateToken as RequestHandler,businessHandler({
  transact,parse:req=>({...parse(params,req.params),...parse(body,req.body)}),
  run:(c,co,i)=>{
   // This is the authenticated human workspace, never an autonomous engine action.
   if(evaluateAuthority({tier:"medium",autonomy:HUMAN_ACTOR,actorIsHuman:true,access:"write"}).decision!=="allow")throw new BusinessHttpError(403,"Offline completion is not authorized");
   return completeOfflineVisit(c,co,i.jobId,i.visitId,i);
  },
  action:"business.visit.transition",resource:data=>data.visit.id,shouldAudit:data=>data.outcome==="committed",log,
 }) as RequestHandler);
}
