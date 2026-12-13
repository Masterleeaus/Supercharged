'use strict';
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

import { Router, Response } from "express";
import { RouteContext, AuthRequest } from "./common";
import { calls, agents, incomingConnections, sipCalls } from "@shared/schema";
import { eq, sql } from "drizzle-orm";
import * as fs from "fs";
import { ElevenLabsService } from "../services/elevenlabs";
import { ElevenLabsPoolService } from "../services/elevenlabs-pool";
import { getTwilioClient } from "../services/twilio-connector";
import { fetchElevenLabsConversation } from "./webhook-routes";
import PDFDocument from "pdfkit";
import { logger } from '../utils/logger';
import { registerAnalyticsReportRoutes } from './analytics-report-routes';

export function createAnalyticsRoutes(ctx: RouteContext): Router {
  const router = Router();
  const { db, storage, authenticateToken, authenticateHybrid, recordingService, elevenLabsService } = ctx;

  // Get all user calls with pagination support
  router.get("/api/calls", authenticateHybrid, async (req: AuthRequest, res: Response) => {
    try {
      const requestsPagination = req.query.page !== undefined || req.query.pageSize !== undefined;
      
      if (requestsPagination) {
        const page = parseInt(req.query.page as string, 10) || 1;
        const pageSize = parseInt(req.query.pageSize as string, 10) || 25;
        const search = req.query.search as string || undefined;
        const status = req.query.status as string || undefined;
        const sentiment = req.query.sentiment as string || undefined;
        const direction = req.query.direction as string || undefined;
        const classification = req.query.classification as string || undefined;
        const tab = req.query.tab as string || undefined;

        const paginatedResponse = await storage.getUserCallsPaginated(req.userId!, {
          page,
          pageSize,
          search,
          status,
          sentiment,
          direction,
          classification,
          tab,
        });

        res.json(paginatedResponse);
      } else {
        const enrichedCalls = await storage.getUserCallsWithDetails(req.userId!);
        res.json(enrichedCalls);
      }
    } catch (error: any) {
      logger.error("Get calls error:", error);
      res.status(500).json({ error: "Failed to get calls" });
    }
  });

  // Get single call details
  router.get("/api/calls/:id", authenticateHybrid, async (req: AuthRequest, res: Response) => {
    try {
      const callWithDetails = await storage.getCallWithDetails(req.params.id);
      if (!callWithDetails) {
        return res.status(404).json({ error: "Call not found" });
      }

      if (callWithDetails.userId === req.userId) {
        // Direct ownership - allow access
      } else if (callWithDetails.campaignId) {
        const campaign = await storage.getCampaignIncludingDeleted(callWithDetails.campaignId);
        if (!campaign || campaign.userId !== req.userId) {
          return res.status(403).json({ error: "Access denied" });
        }
      } else if (callWithDetails.incomingConnectionId) {
        const [connection] = await db
          .select()
          .from(incomingConnections)
          .where(eq(incomingConnections.id, callWithDetails.incomingConnectionId))
          .limit(1);
        if (!connection || connection.userId !== req.userId) {
          return res.status(403).json({ error: "Access denied" });
        }
      } else {
        return res.status(403).json({ error: "Access denied" });
      }

      res.json(callWithDetails);
    } catch (error: any) {
      logger.error("Get call error:", error);
      res.status(500).json({ error: "Failed to get call" });
    }
  });

  // Download call recording - handles all 3 engines: ElevenLabs+Twilio, Twilio+OpenAI, Plivo+OpenAI
  router.get("/api/calls/:id/recording", authenticateHybrid, async (req: AuthRequest, res: Response) => {
    try {
      // Use getCallWithDetails which checks both calls and twilioOpenaiCalls tables
      const callWithDetails = await storage.getCallWithDetails(req.params.id);
      if (!callWithDetails) {
        return res.status(404).json({ error: "Call not found" });
      }

      if (callWithDetails.userId === req.userId) {
        // Direct ownership - allow access
      } else if (callWithDetails.campaignId) {
        const campaign = await storage.getCampaignIncludingDeleted(callWithDetails.campaignId);
        if (!campaign || campaign.userId !== req.userId) {
          return res.status(403).json({ error: "Access denied" });
        }
      } else if (callWithDetails.incomingConnectionId) {
        const [connection] = await db
          .select()
          .from(incomingConnections)
          .where(eq(incomingConnections.id, callWithDetails.incomingConnectionId))
          .limit(1);
        if (!connection || connection.userId !== req.userId) {
          return res.status(403).json({ error: "Access denied" });
        }
      } else {
        return res.status(403).json({ error: "Access denied" });
      }

      // Handle OpenAI widget calls - WebRTC calls don't have server-side recordings
      if (callWithDetails.engine === 'openai') {
        logger.info(`🎙️ [Recording] OpenAI widget call ${callWithDetails.id} - WebRTC calls don't have server-side recordings`);
        return res.status(404).json({ 
          error: "Recording not available", 
          details: "OpenAI widget calls use WebRTC and don't have server-side recordings. The conversation transcript is available instead." 
        });
      }

      // Handle Custom Voice Engine calls (local recording file)
      if (callWithDetails.engine === 'custom-voice-engine') {
        logger.info(`🎙️ [Recording] Fetching Custom Voice Engine recording for session ${callWithDetails.id}`);
        
        // Find the recording details in ve_call_recordings table
        const result = await db.execute(sql`
          SELECT storage_path, status, storage_url FROM ve_call_recordings WHERE session_id = ${callWithDetails.id} LIMIT 1
        `);
        
        logger.info(`🎙️ [Recording] Database query completed. Found ${result.rows.length} recording records in ve_call_recordings.`);
        
        if (result.rows.length > 0) {
          const row = result.rows[0] as any;
          logger.info(`🎙️ [Recording] Found record. status: "${row.status}", storage_path: "${row.storage_path}"`);
          
          if (row.status !== 'available') {
            logger.warn(`🎙️ [Recording] Recording for session ${callWithDetails.id} is not marked as 'available' (current status: ${row.status})`);
          }
          
          const storagePath = row.storage_path;
          if (fs.existsSync(storagePath)) {
            logger.info(`🎙️ [Recording] File exists on disk. Reading and sending: ${storagePath}`);
            const audioBuffer = fs.readFileSync(storagePath);
            res.setHeader('Content-Type', 'audio/wav');
            res.setHeader('Content-Disposition', `inline; filename="call-recording-${callWithDetails.id}.wav"`);
            res.setHeader('Cache-Control', 'no-cache');
            return res.send(audioBuffer);
          } else {
            logger.error(`🎙️ [Recording] ERROR: File path registered in database does not exist on disk: "${storagePath}"`);
          }
        } else {
          logger.warn(`🎙️ [Recording] No database entry found in ve_call_recordings for session ${callWithDetails.id}`);
        }
        
        return res.status(404).json({
          error: "Recording not available",
          details: "No recording found for this Custom Voice Engine session. The file might have been deleted or the call was not recorded."
        });
      }

      // Handle Twilio+OpenAI calls - fetch recording directly from Twilio using twilioSid
      if (callWithDetails.engine === 'twilio-openai') {
        logger.info(`🎙️ [Recording] Fetching Twilio+OpenAI recording for call ${callWithDetails.id}`);
        
        if (callWithDetails.twilioSid) {
          const twilioResult = await recordingService.fetchTwilioRecordingBySid(callWithDetails.twilioSid);
          if (twilioResult) {
            res.setHeader('Content-Type', twilioResult.contentType);
            res.setHeader('Content-Disposition', `inline; filename="call-recording-${callWithDetails.id}.mp3"`);
            res.setHeader('Cache-Control', 'no-cache');
            return res.send(twilioResult.audioBuffer);
          }
        } else {
          logger.warn(`⚠️ [Recording] Call ${callWithDetails.id} has no twilioSid — cannot fetch recording from Twilio API`);
        }
        
        // Try using stored recording URL as fallback
        if (callWithDetails.recordingUrl) {
          const urlResult = await recordingService.fetchTwilioRecordingByUrl(callWithDetails.recordingUrl);
          if (urlResult) {
            res.setHeader('Content-Type', urlResult.contentType);
            res.setHeader('Content-Disposition', `inline; filename="call-recording-${callWithDetails.id}.mp3"`);
            res.setHeader('Cache-Control', 'no-cache');
            return res.send(urlResult.audioBuffer);
          }
        }
        
        logger.warn(`⚠️ [Recording] No recording found for Twilio+OpenAI call ${callWithDetails.id}. twilioSid: ${callWithDetails.twilioSid || 'MISSING'}, storedRecordingUrl: [redacted]. If recordings are visible on the Twilio/ElevenLabs dashboard but not here, check that APP_DOMAIN is correctly set and the recording callback URL ([redacted]) is reachable from Twilio's servers.`);
        return res.status(404).json({ 
          error: "Recording not available", 
          details: "No recording found for this Twilio+OpenAI call. If the call just ended, recordings may take up to 60 seconds to become available. If the issue persists, check that APP_DOMAIN is set correctly and the server is publicly accessible for Twilio webhooks." 
        });
      }

      // Handle Plivo+OpenAI calls - fetch recording from Plivo API or stored URL
      if (callWithDetails.engine === 'plivo-openai') {
        logger.info(`🎙️ [Recording] Fetching Plivo+OpenAI recording for call ${callWithDetails.id}`);
        
        // Get plivoCallUuid directly or from metadata
        const plivoCallUuid = callWithDetails.plivoCallUuid || (callWithDetails.metadata as any)?.plivoCallUuid;
        const plivoCredentialId = (callWithDetails.metadata as any)?.plivoCredentialId;
        
        // Try fetching from Plivo API using call UUID first (most reliable)
        if (plivoCallUuid) {
          const plivoResult = await recordingService.fetchPlivoRecordingByCallUuid(plivoCallUuid, plivoCredentialId);
          if (plivoResult) {
            res.setHeader('Content-Type', plivoResult.contentType);
            res.setHeader('Content-Disposition', `inline; filename="call-recording-${callWithDetails.id}.mp3"`);
            res.setHeader('Cache-Control', 'no-cache');
            return res.send(plivoResult.audioBuffer);
          }
        }
        
        // Fallback: Try stored recording URL
        if (callWithDetails.recordingUrl) {
          const urlResult = await recordingService.fetchPlivoRecordingByUrl(callWithDetails.recordingUrl);
          if (urlResult) {
            res.setHeader('Content-Type', urlResult.contentType);
            res.setHeader('Content-Disposition', `inline; filename="call-recording-${callWithDetails.id}.mp3"`);
            res.setHeader('Cache-Control', 'no-cache');
            return res.send(urlResult.audioBuffer);
          }
        }
        
        return res.status(404).json({ 
          error: "Recording not available", 
          details: "No recording found for this Plivo+OpenAI call. The recording may still be processing." 
        });
      }

      // Handle SIP calls (ElevenLabs SIP + OpenAI SIP)
      if (callWithDetails.engine === 'elevenlabs-sip' || callWithDetails.engine === 'openai-sip') {
        logger.info(`🎙️ [Recording] Fetching SIP recording for call ${callWithDetails.id} (engine: ${callWithDetails.engine})`);
        
        if (callWithDetails.recordingUrl) {
          let isTwilioHosted = false;
          try {
            const hostname = new URL(callWithDetails.recordingUrl).hostname;
            isTwilioHosted = hostname === 'twilio.com' || hostname.endsWith('.twilio.com');
          } catch {
            // Invalid URL — treat as non-Twilio and let the raw fetch branch handle/surface the error
          }
          if (isTwilioHosted) {
            // Twilio-hosted recording URLs require Basic Auth — use the authed fetcher
            const authedResult = await recordingService.fetchTwilioRecordingByUrl(callWithDetails.recordingUrl);
            if (authedResult) {
              res.setHeader('Content-Type', authedResult.contentType);
              res.setHeader('Content-Disposition', `inline; filename="call-recording-${callWithDetails.id}.mp3"`);
              res.setHeader('Cache-Control', 'no-cache');
              return res.send(authedResult.audioBuffer);
            }
            logger.warn(`⚠️ [Recording] Authed fetch of Twilio-hosted SIP recording failed for call ${callWithDetails.id}`);
          } else {
            try {
              const response = await fetch(callWithDetails.recordingUrl);
              if (response.ok) {
                const audioBuffer = Buffer.from(await response.arrayBuffer());
                const contentType = response.headers.get('content-type') || 'audio/mpeg';
                res.setHeader('Content-Type', contentType);
                res.setHeader('Content-Disposition', `inline; filename="call-recording-${callWithDetails.id}.mp3"`);
                res.setHeader('Cache-Control', 'no-cache');
                return res.send(audioBuffer);
              }
            } catch (fetchError: any) {
              logger.warn(`⚠️ [Recording] Failed to fetch SIP recording URL: ${fetchError.message}`);
            }
          }
        }

        if (callWithDetails.elevenlabsConversationId) {
          const result = await recordingService.getRecordingAudio({
            ...callWithDetails,
            elevenLabsConversationId: callWithDetails.elevenlabsConversationId,
          });
          if ('audioBuffer' in result) {
            res.setHeader('Content-Type', result.contentType);
            res.setHeader('Content-Disposition', `inline; filename="call-recording-${callWithDetails.id}.mp3"`);
            res.setHeader('Cache-Control', 'no-cache');
            return res.send(result.audioBuffer);
          }
        }
        
        return res.status(404).json({ 
          error: "Recording not available", 
          details: "No recording found for this SIP call" 
        });
      }

      // Handle ElevenLabs calls (existing logic)
      const result = await recordingService.getRecordingAudio(callWithDetails);
      
      if ('audioBuffer' in result) {
        res.setHeader('Content-Type', result.contentType);
        res.setHeader('Content-Disposition', `inline; filename="call-recording-${callWithDetails.id}.mp3"`);
        res.setHeader('Cache-Control', 'no-cache');
        return res.send(result.audioBuffer);
      } else {
        return res.status(404).json(result);
      }

    } catch (error: any) {
      logger.error("Download recording error:", error);
      res.status(500).json({ error: "Failed to download recording" });
    }
  });

  registerAnalyticsReportRoutes(router, ctx);

  return router;
}
