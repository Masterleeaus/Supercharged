/** Customer Lifecycle read and proposal routes, using the existing business authorization/transaction boundary. */
import type { Express, RequestHandler } from 'express';
import { z } from 'zod';
import { pool } from '../../db';
import { authenticateToken } from '../../middleware/auth';
import { withTenant, type TenantQueryClient } from '../../infrastructure/database/tenant-context';
import { businessHandler, BusinessHttpError } from '../../modules/business/business-http.mjs';
import { readCustomerCareAssessment } from '../../modules/business/customer-care-assessment.mjs';
import { logger } from '../../utils/logger';
import { requestCustomerRebookingProposal } from '../../modules/business/customer-outreach-proposal.mjs';
import { requestCustomerReviewInvitation } from '../../modules/business/customer-review-invitation.mjs';
import { ApprovalService, type ApprovalDb } from '../../modules/approvals/approval-service';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PoolClient } from 'pg';
import { createPostgresPreSendGate } from '../../modules/comms/production-presend-gate.ts';
import { logAuditEvent } from '../../services/audit-log';

const params=z.object({clientId:z.string().uuid(),jobId:z.string().uuid()}).strict();
const empty=z.object({}).strict();
const proposal=z.object({email:z.string().email().max(320),confirmedContact:z.literal(true),confirmedNoContactHold:z.literal(true)}).strict();

function proposalDeps(client:TenantQueryClient,scope:string) {
   // Bind the canonical approval writer to the SAME transaction holding the customer/job lock.
   const approvalDb=drizzle(client as unknown as PoolClient) as unknown as ApprovalDb;
   const approvals=new ApprovalService({tenant:{run:async<T>(co:string,fn:(db:ApprovalDb)=>Promise<T>):Promise<T>=>{
    if(co!==scope)throw new Error('Customer approval scope mismatch');
    return fn(approvalDb);
   }}});
   const run=async<T>(co:string,work:(db:TenantQueryClient)=>Promise<T>):Promise<T>=>{
    if(co!==scope)throw new Error('Customer gate scope mismatch');
    return work(client);
   };
   const gate=createPostgresPreSendGate({pool,run,write:logAuditEvent});
 return {gate,requestApproval:(input:Parameters<ApprovalService['gateAction']>[0])=>approvals.gateAction(input)};
}

const rebookingProposal=proposal.extend({serviceId:z.string().uuid(),inactiveDays:z.number().int().min(1).max(3650)}).strict();

export function registerCustomerCareRoutes(app:Express):void {
 const handler=businessHandler({
  transact:(companyId,work)=>withTenant(pool,companyId,work),
  parse:req=>{
   const parsed=params.safeParse(req.params);
   if(!parsed.success||!empty.safeParse(req.query).success||!empty.safeParse(req.body??{}).success)
    throw new BusinessHttpError(400,'Invalid customer care request');
   return {clientId:parsed.data.clientId.toLowerCase(),jobId:parsed.data.jobId.toLowerCase()};
  },
  run:(client,companyId,input)=>readCustomerCareAssessment(client,companyId.toLowerCase(),input.clientId,input.jobId),
  log:error=>logger.error('[Customer care] Assessment failed',error),
 });
 app.get('/api/desk/clients/:clientId/jobs/:jobId/care-assessment',
  authenticateToken as RequestHandler,
  (_req,res,next)=>{res.setHeader('Cache-Control','no-store');next();},
  handler as RequestHandler);
 // No send route: the existing approval queue receives an exact, durable proposal.
 const propose=businessHandler({
  transact:(companyId,work)=>withTenant(pool,companyId,work),
  parse:req=>{
   const scoped=params.safeParse(req.params), body=proposal.safeParse(req.body);
   if(!scoped.success||!body.success||!empty.safeParse(req.query).success)throw new BusinessHttpError(400,'Invalid review proposal');
   return {clientId:scoped.data.clientId.toLowerCase(),jobId:scoped.data.jobId.toLowerCase(),actorId:req.user.id,body:body.data};
  },
  run:(client,companyId,input)=>{
   const scope=companyId.toLowerCase();
   return requestCustomerReviewInvitation(client,scope,input.clientId,input.jobId,input.actorId,input.body,proposalDeps(client,scope));
  },
  log:error=>logger.error('[Customer care] Review proposal failed',error),
 });
 app.post('/api/desk/clients/:clientId/jobs/:jobId/review-invitation',authenticateToken as RequestHandler,
  (_req,res,next)=>{res.setHeader('Cache-Control','no-store');if(process.env.CUSTOMER_LIFECYCLE_ENABLED!=='true')return res.status(404).json({error:'Review proposals are not enabled'});next();},propose as RequestHandler);
 const rebook=businessHandler({
  transact:(companyId,work)=>withTenant(pool,companyId,work),
  parse:req=>{
   const scoped=params.safeParse(req.params), body=rebookingProposal.safeParse(req.body);
   if(!scoped.success||!body.success||!empty.safeParse(req.query).success)throw new BusinessHttpError(400,'Invalid rebooking proposal');
   return {clientId:scoped.data.clientId.toLowerCase(),jobId:scoped.data.jobId.toLowerCase(),actorId:req.user.id,body:{...body.data,serviceId:body.data.serviceId.toLowerCase()}};
  },
  run:(client,companyId,input)=>{const scope=companyId.toLowerCase();return requestCustomerRebookingProposal(client,scope,input.clientId,input.jobId,input.actorId,input.body,proposalDeps(client,scope));},
  log:error=>logger.error('[Customer care] Rebooking proposal failed',error),
 });
 app.post('/api/desk/clients/:clientId/jobs/:jobId/rebooking-proposal',authenticateToken as RequestHandler,
  (_req,res,next)=>{res.setHeader('Cache-Control','no-store');if(process.env.CUSTOMER_LIFECYCLE_ENABLED!=='true')return res.status(404).json({error:'Rebooking proposals are not enabled'});next();},rebook as RequestHandler);
}
