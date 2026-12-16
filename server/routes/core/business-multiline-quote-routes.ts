import type { Express, RequestHandler } from "express";
import { z } from "zod";
import { pool } from "../../db";
import { authenticateToken } from "../../middleware/auth";
import { withTenant } from "../../infrastructure/database/tenant-context";
import { businessHandler, BusinessHttpError } from "../../modules/business/business-http.mjs";
import { createMultilineQuote } from "../../modules/business/multiline-quote-store.mjs";
import { logger } from "../../utils/logger";

const uuid=z.string().uuid();
const bps=z.number().int().min(0).max(10000);
const schema=z.object({
 clientId:uuid,propertyId:uuid.nullable().optional(),creationKey:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).refine(v=>!v.startsWith("booking_")),
 notes:z.string().max(4000).nullable().optional(),expiresAt:z.string().datetime({offset:true}).transform(v=>new Date(v)).nullable().optional(),
 discountBps:bps,lines:z.array(z.object({id:uuid,serviceId:uuid,durationMinutes:z.number().int().min(5).max(480),quantity:z.number().int().min(1).max(1000000),discountBps:bps,taxBps:bps}).strict()).min(1).max(200),
}).strict();

export function registerBusinessMultilineQuoteRoutes(app:Express):void {
 const handler=businessHandler({
  transact:(companyId,work)=>withTenant(pool,companyId,work),
  parse:req=>{const result=schema.safeParse(req.body);if(!result.success)throw new BusinessHttpError(400,"Invalid multiline quote request");return result.data;},
  run:(client,companyId,input)=>createMultilineQuote(client,companyId,input),
  action:"business.quote.create",resource:data=>data.quote.id,shouldAudit:data=>data.created!==false,
  log:error=>logger.error("[Business multiline quote] request failed",error),
 });
 app.post("/api/desk/business/quotes/multiline",authenticateToken as RequestHandler,handler as RequestHandler);
}
