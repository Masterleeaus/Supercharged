/**
 * ============================================================
 * Plivo + OpenAI Engine API Routes
 * 
 * Provides endpoints for:
 * - OpenAI voices list
 * - Model tier configuration
 * - OpenAI credential pool management (admin)
 * - Plivo credential management (admin)
 * ============================================================
 */
// Split out of plivo-api.ts for issue #17 (no route file over about 800 lines). Paths, guards and responses are unchanged.
import { Router, Request, Response, NextFunction } from 'express';
import { OPENAI_VOICES, MODEL_TIER_CONFIG } from '../types';
import type { ModelTier } from '../types';
import { OpenAIPoolService } from '../services/openai-pool.service';
import { PlivoPhoneService } from '../services/plivo-phone.service';
import { db } from '../../../db';
import { plivoCredentials, plivoPhonePricing, openaiCredentials } from '@shared/schema';
import { eq, desc, and, inArray } from 'drizzle-orm';
import { getDomain } from '../../../utils/domain';
import { checkAdminOrTeamMember, requireAdminPermission, AdminRequest } from '../../../middleware/admin-auth';
import { logger } from '../../../utils/logger';
import type { AuthRequest } from './plivo-api';

export function registerPlivoIncomingConnectionRoutes(router: Router, deps: { requireAuth: (req: AuthRequest, res: Response, next: Function) => unknown }): void {
  const { requireAuth } = deps;
  // ============================================================
  // USER ENDPOINTS - Plivo Incoming Connections
  // ============================================================

  /**
   * GET /api/plivo/incoming-connections
   * List user's Plivo phone numbers with assigned agent info for incoming call routing
   */
  router.get('/api/plivo/incoming-connections', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { plivoPhoneNumbers, agents, campaigns } = await import('@shared/schema');
      const { and, inArray, isNull } = await import('drizzle-orm');
      
      // Get user's Plivo phone numbers with their assigned agents
      const phoneNumbers = await db
        .select({
          id: plivoPhoneNumbers.id,
          phoneNumber: plivoPhoneNumbers.phoneNumber,
          friendlyName: plivoPhoneNumbers.friendlyName,
          country: plivoPhoneNumbers.country,
          region: plivoPhoneNumbers.region,
          status: plivoPhoneNumbers.status,
          assignedAgentId: plivoPhoneNumbers.assignedAgentId,
        })
        .from(plivoPhoneNumbers)
        .where(
          and(
            eq(plivoPhoneNumbers.userId, req.userId!),
            inArray(plivoPhoneNumbers.status, ['active', 'assigned'])
          )
        );

      // Get assigned agent details
      const assignedAgentIds = phoneNumbers
        .filter(pn => pn.assignedAgentId)
        .map(pn => pn.assignedAgentId!);
      
      const assignedAgents = assignedAgentIds.length > 0 
        ? await db
            .select({
              id: agents.id,
              name: agents.name,
              type: agents.type,
              telephonyProvider: agents.telephonyProvider,
            })
            .from(agents)
            .where(inArray(agents.id, assignedAgentIds))
        : [];

      const agentMap = new Map(assignedAgents.map(a => [a.id, a]));

      // Get available Plivo agents (telephonyProvider = 'plivo' and type = 'incoming' only)
      // Flow agents should not appear in incoming connections dropdown
      const availableAgents = await db
        .select({
          id: agents.id,
          name: agents.name,
          type: agents.type,
          telephonyProvider: agents.telephonyProvider,
        })
        .from(agents)
        .where(
          and(
            eq(agents.userId, req.userId!),
            eq(agents.telephonyProvider, 'plivo'),
            eq(agents.type, 'incoming'),
            eq(agents.isActive, true)
          )
        );

      // Check which phones have active campaign conflicts
      const activeStatuses = ['pending', 'running', 'scheduled', 'paused'];
      const phoneIdsToCheck = phoneNumbers.filter(pn => !pn.assignedAgentId).map(pn => pn.id);
      
      const activeCampaigns = phoneIdsToCheck.length > 0 ? await db
        .select({
          phoneNumberId: campaigns.phoneNumberId,
          campaignName: campaigns.name,
          campaignStatus: campaigns.status,
        })
        .from(campaigns)
        .where(
          and(
            inArray(campaigns.phoneNumberId, phoneIdsToCheck),
            inArray(campaigns.status, activeStatuses),
            isNull(campaigns.deletedAt)
          )
        ) : [];

      const conflictMap = new Map<string, { campaignName: string; campaignStatus: string }>();
      for (const campaign of activeCampaigns) {
        if (campaign.phoneNumberId && !conflictMap.has(campaign.phoneNumberId)) {
          conflictMap.set(campaign.phoneNumberId, {
            campaignName: campaign.campaignName,
            campaignStatus: campaign.campaignStatus,
          });
        }
      }

      // Format response
      const connections = phoneNumbers
        .filter(pn => pn.assignedAgentId)
        .map(pn => ({
          phoneNumberId: pn.id,
          phoneNumber: pn.phoneNumber,
          friendlyName: pn.friendlyName,
          country: pn.country,
          agent: agentMap.get(pn.assignedAgentId!) || null,
        }));

      const availablePhoneNumbers = phoneNumbers
        .filter(pn => !pn.assignedAgentId)
        .map(pn => {
          const conflict = conflictMap.get(pn.id);
          return {
            id: pn.id,
            phoneNumber: pn.phoneNumber,
            friendlyName: pn.friendlyName,
            country: pn.country,
            region: pn.region,
            isConflicted: !!conflict,
            conflictReason: conflict 
              ? `Used by campaign "${conflict.campaignName}" (${conflict.campaignStatus})`
              : null,
          };
        });

      res.json({
        connections,
        availablePhoneNumbers,
        availableAgents,
        stats: {
          totalConnections: connections.length,
          availableNumbers: availablePhoneNumbers.filter(pn => !pn.isConflicted).length,
          totalAgents: availableAgents.length,
        },
      });
    } catch (error: any) {
      logger.error('[Plivo API] Error fetching incoming connections:', error);
      res.status(500).json({ error: 'Failed to fetch incoming connections' });
    }
  });

  /**
   * POST /api/plivo/incoming-connections
   * Assign an agent to a Plivo phone number for incoming call routing
   */
  router.post('/api/plivo/incoming-connections', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { phoneNumberId, agentId } = req.body;
      const { plivoPhoneNumbers, agents } = await import('@shared/schema');
      const { and } = await import('drizzle-orm');

      if (!phoneNumberId || !agentId) {
        return res.status(400).json({ error: 'Phone number ID and agent ID are required' });
      }

      // Verify phone number belongs to user
      const [phoneNumber] = await db
        .select()
        .from(plivoPhoneNumbers)
        .where(
          and(
            eq(plivoPhoneNumbers.id, phoneNumberId),
            eq(plivoPhoneNumbers.userId, req.userId!)
          )
        )
        .limit(1);

      if (!phoneNumber) {
        return res.status(404).json({ error: 'Phone number not found' });
      }

      if (phoneNumber.assignedAgentId) {
        return res.status(400).json({ error: 'Phone number already has an assigned agent' });
      }

      // Verify agent belongs to user and is Plivo-based
      const [agent] = await db
        .select()
        .from(agents)
        .where(
          and(
            eq(agents.id, agentId),
            eq(agents.userId, req.userId!),
            eq(agents.telephonyProvider, 'plivo')
          )
        )
        .limit(1);

      if (!agent) {
        return res.status(404).json({ error: 'Agent not found or not configured for Plivo' });
      }

      // Assign agent to phone number
      await db
        .update(plivoPhoneNumbers)
        .set({ 
          assignedAgentId: agentId,
          updatedAt: new Date(),
        })
        .where(eq(plivoPhoneNumbers.id, phoneNumberId));

      logger.info(`[Plivo API] Assigned agent ${agentId} to phone number`);

      // Configure Plivo webhooks to route incoming calls to our endpoint
      try {
        const domain = getDomain();
        // Ensure we have a full URL with protocol
        const baseUrl = domain.startsWith('http://') || domain.startsWith('https://') 
          ? domain 
          : `https://${domain}`;
        
        await PlivoPhoneService.configureWebhooks(phoneNumberId, baseUrl);
        logger.info(`[Plivo API] Webhooks configured for incoming calls`);
      } catch (webhookError: any) {
        logger.error(`[Plivo API] Failed to configure webhooks:`, webhookError.message);
        // Continue anyway - agent is assigned, but webhooks may need manual config
      }

      res.json({
        success: true,
        message: 'Agent assigned to phone number successfully',
        phoneNumberId,
        agentId,
        agentName: agent.name,
      });
    } catch (error: any) {
      logger.error('[Plivo API] Error assigning agent to phone number:', error);
      res.status(500).json({ error: 'Failed to assign agent' });
    }
  });

  /**
   * DELETE /api/plivo/incoming-connections/:phoneNumberId
   * Unassign agent from a Plivo phone number
   */
  router.delete('/api/plivo/incoming-connections/:phoneNumberId', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const { phoneNumberId } = req.params;
      const { plivoPhoneNumbers } = await import('@shared/schema');
      const { and } = await import('drizzle-orm');

      // Verify phone number belongs to user
      const [phoneNumber] = await db
        .select()
        .from(plivoPhoneNumbers)
        .where(
          and(
            eq(plivoPhoneNumbers.id, phoneNumberId),
            eq(plivoPhoneNumbers.userId, req.userId!)
          )
        )
        .limit(1);

      if (!phoneNumber) {
        return res.status(404).json({ error: 'Phone number not found' });
      }

      if (!phoneNumber.assignedAgentId) {
        return res.status(400).json({ error: 'Phone number has no assigned agent' });
      }

      // Clear webhooks from Plivo
      try {
        await PlivoPhoneService.clearWebhooks(phoneNumberId);
        logger.info(`[Plivo API] Webhooks cleared`);
      } catch (webhookError: any) {
        logger.error(`[Plivo API] Failed to clear webhooks:`, webhookError.message);
        // Continue anyway - agent will still be unassigned
      }

      // Remove agent assignment
      await db
        .update(plivoPhoneNumbers)
        .set({ 
          assignedAgentId: null,
          updatedAt: new Date(),
        })
        .where(eq(plivoPhoneNumbers.id, phoneNumberId));

      logger.info(`[Plivo API] Unassigned agent from phone number`);

      res.json({
        success: true,
        message: 'Agent unassigned from phone number successfully',
        phoneNumberId,
      });
    } catch (error: any) {
      logger.error('[Plivo API] Error unassigning agent from phone number:', error);
      res.status(500).json({ error: 'Failed to unassign agent' });
    }
  });
}
