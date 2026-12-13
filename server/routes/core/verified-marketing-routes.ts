/**
 * Explicit, async production composition for comms Marketing.
 * No routes are mounted until the persisted store and restricted RLS policy
 * have passed the current database readiness check.
 */
import type { Express, RequestHandler } from 'express';
import { createVerifiedMarketingService } from '../../modules/marketing/production-service.ts';
import { chatbotReferences, unavailableCampaignReferences } from '../../modules/marketing/reference-adapters.ts';
import { createDrizzleChatbotStorage } from '../../modules/chatbot/chatbot-storage.ts';
import type { ChatbotStorage } from '../../modules/chatbot/chatbot-storage.ts';
import type { CampaignRefs } from '../../modules/marketing/ports.ts';
import type { TenantPool } from '../../infrastructure/database/tenant-context.ts';
import type { MarketingSchemaProbe } from '../../modules/marketing/schema-readiness.ts';
import { registerOptionalCommsRoutes } from './optional-comms-routes.ts';
import { createVerifiedInboxService } from '../../modules/inbox/production-service.ts';
import { createCanonicalInboxApprovalService } from '../../modules/inbox/canonical-production-approval.ts';
import type { CanonicalApprovalPortSource } from '../../modules/inbox/approval-port.ts';
import type { PreSendGate } from '../../modules/comms/presend-gate.ts';
import { createPostgresPreSendGate } from '../../modules/comms/production-presend-gate.ts';
import type { AuditWriter } from '../../modules/comms/audit-sink.ts';
import type { SuppressionList } from '../../modules/comms/suppression.ts';
import type { OptOutReplySender } from '../../modules/inbox/inbound-optout.ts';
export interface VerifiedCommsDependencies {
 authenticate:RequestHandler;
 requireCompanyScope:RequestHandler;
 requireRole:(...roles:string[])=>RequestHandler;
 pool:TenantPool;
 schemaProbe:MarketingSchemaProbe;
 chatbots?:Pick<ChatbotStorage,'findChatbot'>;
 campaigns?:CampaignRefs;
 approvalService?:CanonicalApprovalPortSource;
 /** Pre-send gate for inbox sends. Optional: when absent, the production gate is built from auditWrite. */
 compliance?:PreSendGate;
 /** Durable audit writer (logAuditEvent in production). Needed to record blocked sends when no gate is given. */
 auditWrite?:AuditWriter;
 /** Required when COMMS_INBOX_ENABLED is true: the durable suppression list shared with the send paths. */
 suppression?:SuppressionList;
 /** Required when COMMS_INBOX_ENABLED is true: sends the STOP and START confirmation. */
 optOutReply?:OptOutReplySender;
 env?:Record<string,string|undefined>;
}
export async function registerVerifiedCommsRoutes(app:Pick<Express,'use'>,deps:VerifiedCommsDependencies) {
 if(!deps)throw new Error('comms: verified dependencies required');
 const env=deps.env??process.env;
 const enabled=env.COMMS_MARKETING_ENABLED==='true';
 const inboxEnabled=env.COMMS_INBOX_ENABLED==='true';
 // Auth, company and role guard validation happens before any DB inspection.
 if(typeof deps.authenticate!=='function'||typeof deps.requireCompanyScope!=='function'||typeof deps.requireRole!=='function') {
  throw new Error('comms: authentication, company scope and role guards required');
 }
 const marketing=enabled ? await createVerifiedMarketingService({
  pool:deps.pool,
  schemaProbe:deps.schemaProbe,
  chatbots:chatbotReferences(deps.chatbots??createDrizzleChatbotStorage()),
  // Campaign storage is still an unpromoted draft; never use legacy voice campaigns.
  campaigns:deps.campaigns??unavailableCampaignReferences(),
 }) : undefined;
 // Both enabled backends verify before any route is mounted.
 let compliance:PreSendGate|undefined=deps.compliance;
 // No pool: leave the gate unset so createVerifiedInboxService refuses with its PostgreSQL pool error.
 if(inboxEnabled&&!compliance&&deps.pool){
  if(typeof deps.auditWrite!=='function')throw new Error('comms: inbox requires a pre-send gate or an audit writer');
  // Durable suppression and consent (comms_consent_events, #553), both read through withTenant.
  compliance=createPostgresPreSendGate({pool:deps.pool,write:deps.auditWrite});
 }
 const inbox=inboxEnabled?await createVerifiedInboxService({
  pool:deps.pool,schemaProbe:deps.schemaProbe,
  approvalService:deps.approvalService??await createCanonicalInboxApprovalService(deps.pool),
  compliance:compliance as PreSendGate,
  // Fails closed: createVerifiedInboxService refuses to build without both.
  suppression:deps.suppression as SuppressionList,
  optOutReply:deps.optOutReply as OptOutReplySender,
 }):undefined;
 return registerOptionalCommsRoutes(app,{
  authenticate:deps.authenticate, requireCompanyScope:deps.requireCompanyScope,
  requireRole:deps.requireRole,marketing,inbox,env,
 });
}
