/**
 * ============================================================
 * © 2025 Titan Zero Private Limited
 * Original Author: BTPL Engineering Team
 * Website: https://diploy.in
 * Contact: cs@diploy.in
 *
 * Licensed under the MIT License. See the LICENSE file at the repository root.
 * Copyright (c) Titan Zero.
 * ============================================================
 */
// Split out of incoming-connections-routes.ts for issue #17 (no route file over about 800 lines). Paths, guards and responses are unchanged.
import { Router, Response } from "express";
import { db } from "../db";
import { incomingConnections, agents, phoneNumbers, insertIncomingConnectionSchema, campaigns } from "@shared/schema";
import { eq, and, isNull, or, inArray, ne } from "drizzle-orm";
import { type AuthRequest } from "../middleware/auth";
import { authenticateHybrid } from "../middleware/hybrid-auth";
import { getCompanyScope, CompanyScopeError } from "../middleware/company-scope";
import { twilioService } from "../services/twilio";
import { getDomain } from "../utils/domain";
import { PhoneMigrator } from "../engines/elevenlabs-migration";
import { logger } from '../utils/logger';

export function registerIncomingConnectionDiagnosticsRoutes(router: Router, deps: { companyForRead: (req: AuthRequest, res: Response) => string | null }): void {
  const { companyForRead } = deps;

// GET /api/incoming-connections/:id/diagnose - Diagnostic check for an incoming connection
router.get("/:id/diagnose", authenticateHybrid, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    const companyId = companyForRead(req, res);
    if (!companyId) return;

    const { id } = req.params;
    const diagnostics: any = { checks: [] };

    // Get connection with full details
    const connection = await db
      .select({
        id: incomingConnections.id,
        agentId: incomingConnections.agentId,
        phoneNumberId: incomingConnections.phoneNumberId,
        createdAt: incomingConnections.createdAt,
        agent: {
          id: agents.id,
          name: agents.name,
          type: agents.type,
          elevenLabsAgentId: agents.elevenLabsAgentId,
          elevenLabsCredentialId: agents.elevenLabsCredentialId,
        },
        phoneNumber: {
          id: phoneNumbers.id,
          phoneNumber: phoneNumbers.phoneNumber,
          twilioSid: phoneNumbers.twilioSid,
          elevenLabsPhoneNumberId: phoneNumbers.elevenLabsPhoneNumberId,
          elevenLabsCredentialId: phoneNumbers.elevenLabsCredentialId,
        },
      })
      .from(incomingConnections)
      .leftJoin(agents, eq(incomingConnections.agentId, agents.id))
      .leftJoin(phoneNumbers, eq(incomingConnections.phoneNumberId, phoneNumbers.id))
      .where(and(eq(incomingConnections.id, id), eq(incomingConnections.userId, userId), eq(incomingConnections.companyId, companyId)))
      .limit(1);

    if (!connection.length) {
      return res.status(404).json({ message: "Connection not found" });
    }

    const conn = connection[0];
    diagnostics.connection = { id: conn.id, createdAt: conn.createdAt };

    // Check 1: Agent type
    diagnostics.checks.push({
      name: 'agent_type',
      status: conn.agent?.type === 'incoming' ? 'pass' : 'fail',
      detail: `Agent type: ${conn.agent?.type || 'unknown'} (expected: incoming)`,
    });

    // Check 2: Agent has ElevenLabs ID
    diagnostics.checks.push({
      name: 'agent_elevenlabs_id',
      status: conn.agent?.elevenLabsAgentId ? 'pass' : 'fail',
      detail: `ElevenLabs Agent ID: ${conn.agent?.elevenLabsAgentId || 'MISSING'}`,
    });

    // Check 3: Phone has ElevenLabs ID
    diagnostics.checks.push({
      name: 'phone_elevenlabs_id',
      status: conn.phoneNumber?.elevenLabsPhoneNumberId ? 'pass' : 'fail',
      detail: `ElevenLabs Phone ID: ${conn.phoneNumber?.elevenLabsPhoneNumberId || 'MISSING'}`,
    });

    // Check 4: Phone has Twilio SID
    diagnostics.checks.push({
      name: 'phone_twilio_sid',
      status: conn.phoneNumber?.twilioSid ? 'pass' : 'fail',
      detail: `Twilio SID: ${conn.phoneNumber?.twilioSid || 'MISSING'}`,
    });

    // Check 5: Credential alignment
    diagnostics.checks.push({
      name: 'credential_alignment',
      status: conn.agent?.elevenLabsCredentialId === conn.phoneNumber?.elevenLabsCredentialId ? 'pass' : 'warn',
      detail: `Agent credential: ${conn.agent?.elevenLabsCredentialId || 'none'}, Phone credential: ${conn.phoneNumber?.elevenLabsCredentialId || 'none'}`,
    });

    // Check 6: Verify agent on ElevenLabs (live check)
    if (conn.agent?.elevenLabsAgentId && conn.agent?.elevenLabsCredentialId) {
      try {
        const elevenLabsPoolModule = await import('../services/elevenlabs-pool');
        const credential = await elevenLabsPoolModule.ElevenLabsPoolService.getCredentialById(
          conn.agent.elevenLabsCredentialId
        );

        if (credential) {
          const elevenLabsModule = await import('../services/elevenlabs');
          const elevenLabsService = new elevenLabsModule.ElevenLabsService(credential.apiKey);

          const elAgent = await elevenLabsService.verifyAgent(conn.agent.elevenLabsAgentId);
          const agentConfig = (elAgent as any)?.conversation_config;
          const voice = agentConfig?.tts?.voice_id;
          const model = agentConfig?.agent?.prompt?.llm;
          const prompt = agentConfig?.agent?.prompt?.prompt;
          const hasWorkflow = !!(elAgent as any)?.workflow;

          diagnostics.checks.push({
            name: 'elevenlabs_agent_exists',
            status: 'pass',
            detail: `Agent "${elAgent.name}" exists on ElevenLabs`,
          });

          diagnostics.checks.push({
            name: 'elevenlabs_agent_voice',
            status: voice ? 'pass' : 'fail',
            detail: voice ? `Voice configured: ${voice}` : 'NO VOICE CONFIGURED — this causes application error',
          });

          diagnostics.checks.push({
            name: 'elevenlabs_agent_model',
            status: model ? 'pass' : 'fail',
            detail: model ? `LLM model: ${model}` : 'NO LLM MODEL CONFIGURED — this causes application error',
          });

          diagnostics.checks.push({
            name: 'elevenlabs_agent_prompt',
            status: prompt ? 'pass' : 'warn',
            detail: prompt ? `System prompt: ${prompt.length} chars` : 'No system prompt set',
          });

          diagnostics.checks.push({
            name: 'elevenlabs_agent_workflow',
            status: hasWorkflow ? 'fail' : 'pass',
            detail: hasWorkflow ? 'HAS WORKFLOW — incoming agents must NOT have workflows' : 'No workflow (correct)',
          });

          // Check phone number assignment on ElevenLabs
          if (conn.phoneNumber?.elevenLabsPhoneNumberId) {
            try {
              const phoneDetails = await elevenLabsService.getPhoneNumber(conn.phoneNumber.elevenLabsPhoneNumberId);
              diagnostics.checks.push({
                name: 'elevenlabs_phone_assigned',
                status: (phoneDetails as any)?.inbound_agent_id ? 'pass' : 'fail',
                detail: `Inbound agent on phone: ${(phoneDetails as any)?.inbound_agent_id || 'NOT ASSIGNED'}`,
              });
              diagnostics.checks.push({
                name: 'elevenlabs_phone_inbound_support',
                status: (phoneDetails as any)?.supports_inbound ? 'pass' : 'fail',
                detail: `Supports inbound: ${(phoneDetails as any)?.supports_inbound || false}`,
              });
            } catch (phoneErr: any) {
              diagnostics.checks.push({
                name: 'elevenlabs_phone_assigned',
                status: 'fail',
                detail: `Failed to check phone: ${phoneErr.message}`,
              });
            }
          }

          // Check Twilio webhook - we can't directly verify the voiceUrl via private API,
          // but we can confirm the SID exists and remind the user to verify
          if (conn.phoneNumber?.twilioSid) {
            diagnostics.checks.push({
              name: 'twilio_webhook_target',
              status: 'warn',
              detail: `Twilio SID present: ${conn.phoneNumber.twilioSid}. Verify manually: Twilio Console → Phone Numbers → ${conn.phoneNumber.phoneNumber} → Voice → should point to https://api.elevenlabs.io/twilio/inbound_call`,
            });
          } else {
            diagnostics.checks.push({
              name: 'twilio_webhook_target',
              status: 'fail',
              detail: 'No Twilio SID — webhook cannot be configured automatically',
            });
          }
        } else {
          diagnostics.checks.push({
            name: 'elevenlabs_credential',
            status: 'fail',
            detail: `Credential not found in pool for ID: ${conn.agent.elevenLabsCredentialId}`,
          });
        }
      } catch (verifyErr: any) {
        diagnostics.checks.push({
          name: 'elevenlabs_agent_exists',
          status: 'fail',
          detail: `Agent verification failed: ${verifyErr.message}`,
        });
      }
    }

    const failCount = diagnostics.checks.filter((c: any) => c.status === 'fail').length;
    const warnCount = diagnostics.checks.filter((c: any) => c.status === 'warn').length;
    diagnostics.summary = failCount === 0 && warnCount === 0
      ? 'All checks passed — incoming calls should work'
      : `${failCount} failure(s), ${warnCount} warning(s) — check details below`;

    res.json(diagnostics);
  } catch (error: any) {
    logger.error("Error diagnosing connection:", error);
    res.status(500).json({ message: "Failed to diagnose connection", error: error.message });
  }
});

// GET /api/incoming-connections/validate-twilio - Check if Twilio credentials are valid
router.get("/validate-twilio", authenticateHybrid, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const result: any = { checks: [] };

    // Check 1: Are credentials configured?
    try {
      const twilioConnector = await import('../services/twilio-connector');
      const twilioSid = await twilioConnector.getTwilioAccountSid();
      const twilioToken = await twilioConnector.getTwilioAuthToken();

      result.checks.push({
        name: 'credentials_configured',
        status: 'pass',
        detail: `SID: ${twilioSid.substring(0, 8)}...${twilioSid.substring(twilioSid.length - 4)}`,
      });

      // Check 2: Are credentials valid? (try to fetch account)
      try {
        const twilio = (await import('twilio')).default;
        const client = twilio(twilioSid, twilioToken);
        const account = await client.api.accounts(twilioSid).fetch();

        result.checks.push({
          name: 'credentials_valid',
          status: 'pass',
          detail: `Account: ${account.friendlyName}, Status: ${account.status}`,
        });

        // Check 3: Can we list phone numbers?
        try {
          const phones = await client.incomingPhoneNumbers.list({ limit: 5 });
          result.checks.push({
            name: 'can_list_phones',
            status: 'pass',
            detail: `Found ${phones.length} phone number(s) (showing max 5)`,
          });
        } catch (phoneErr: any) {
          result.checks.push({
            name: 'can_list_phones',
            status: 'warn',
            detail: `Cannot list phones: ${phoneErr.message}`,
          });
        }
      } catch (authErr: any) {
        result.checks.push({
          name: 'credentials_valid',
          status: 'fail',
          detail: `Authentication failed: ${authErr.message}`,
        });
      }
    } catch (credErr: any) {
      result.checks.push({
        name: 'credentials_configured',
        status: 'fail',
        detail: `No credentials found: ${credErr.message}`,
      });
    }

    const failCount = result.checks.filter((c: any) => c.status === 'fail').length;
    result.summary = failCount === 0
      ? 'Twilio credentials are valid — incoming calls should work'
      : `${failCount} failure(s) — fix Twilio credentials in Admin Panel → Settings`;

    res.json(result);
  } catch (error: any) {
    logger.error("Error validating Twilio:", error);
    res.status(500).json({ message: "Failed to validate Twilio credentials", error: error.message });
  }
});
}
