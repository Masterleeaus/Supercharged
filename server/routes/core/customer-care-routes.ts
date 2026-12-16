/** Customer Management read-only route, using the existing business authorization/transaction boundary. */
import type { Express, RequestHandler } from 'express';
import { z } from 'zod';
import { pool } from '../../db';
import { authenticateToken } from '../../middleware/auth';
import { withTenant } from '../../infrastructure/database/tenant-context';
import { businessHandler, BusinessHttpError } from '../../modules/business/business-http.mjs';
import { readCustomerCareAssessment } from '../../modules/business/customer-care-assessment.mjs';
import { logger } from '../../utils/logger';

const params=z.object({clientId:z.string().uuid(),jobId:z.string().uuid()}).strict();
const empty=z.object({}).strict();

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
}
