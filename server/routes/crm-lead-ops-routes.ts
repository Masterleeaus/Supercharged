/**
 * ============================================================
 * CRM Routes - Lead Management API
 * Isolated module for CRM functionality
 * ============================================================
 */
// Split out of crm-routes.ts for issue #17 (no route file over about 800 lines). Paths, guards and responses are unchanged.
import { Router, Request, Response } from 'express';
import { CRMStorage, DEFAULT_STAGES } from '../storage/crm-storage';
import { insertLeadSchema, insertLeadStageSchema, insertLeadNoteSchema, AI_LEAD_CATEGORIES, AI_CATEGORY_LABELS, AI_CATEGORY_COLORS, AI_CATEGORY_PRIORITY, determineAICategory, type AILeadCategory } from '@shared/schema';
import { z } from 'zod';
import { getTeamService } from '../plugins/team-management-adapter';
import { getCompanyScope, CompanyScopeError } from '../middleware/company-scope';
import { logger } from '../utils/logger.ts';
import type { AuthRequest } from './crm-routes.ts';

export function registerCrmLeadOpsRoutes(router: Router, deps: { requireAuth: (req: AuthRequest, res: Response, next: Function) => unknown; logTeamActivity: (req: AuthRequest, action: string, targetType: string, targetId?: string, metadata?: Record<string, any>) => Promise<void> }): void {
  const { requireAuth, logTeamActivity } = deps;
// ============================================================
// Bulk Actions
// ============================================================

router.post('/leads/bulk/ai-category', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { ids, aiCategory } = req.body;

    if (!Array.isArray(ids) || !aiCategory) {
      return res.status(400).json({ error: 'ids array and aiCategory are required' });
    }

    if (!Object.values(AI_LEAD_CATEGORIES).includes(aiCategory)) {
      return res.status(400).json({ error: 'Invalid AI category' });
    }

    let updated = 0;
    for (const id of ids) {
      const lead = await CRMStorage.getLeadById(id, req.userId!);
      if (lead) {
        await CRMStorage.updateLead(id, req.userId!, { aiCategory });
        await CRMStorage.createActivity({
          leadId: id,
          userId: req.userId!,
          activityType: 'stage_change',
          title: 'Category Changed',
          description: `Lead moved to ${aiCategory.replace(/_/g, ' ')}`,
        });
        updated++;
      }
    }

    res.json({ success: true, count: updated });
  } catch (error: any) {
    logger.error('[CRM] Error bulk updating AI category:', error);
    res.status(500).json({ error: 'Failed to bulk update AI category' });
  }
});

router.post('/leads/bulk/stage', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { ids, stage, stageId } = req.body;

    if (!Array.isArray(ids) || !stage) {
      return res.status(400).json({ error: 'ids array and stage are required' });
    }

    // Get stage name for activity logging
    const stages = await CRMStorage.getStagesByUser(req.userId!);
    const targetStage = stages.find(s => s.id === stageId || s.name.toLowerCase().replace(/\s+/g, '_') === stage);
    const stageName = targetStage?.name || stage;

    // Get current leads to log stage changes
    const currentLeads = await Promise.all(
      ids.map(id => CRMStorage.getLeadById(id, req.userId!))
    );

    const count = await CRMStorage.bulkUpdateStage(ids, req.userId!, stage, stageId);

    // Log activity for each lead
    for (const lead of currentLeads) {
      if (lead && lead.stage !== stage) {
        const fromStageName = stages.find(s => s.id === lead.stageId)?.name || lead.stage;
        await CRMStorage.logStageChange(lead.id, req.userId!, lead.stage, stage, fromStageName, stageName);
      }
    }

    // Log team member activity
    await logTeamActivity(req, 'bulk_update_stage', 'leads', undefined, {
      leadCount: ids.length,
      toStage: stageName,
    });

    res.json({ success: true, updated: count });
  } catch (error: any) {
    logger.error('[CRM] Error bulk updating stage:', error);
    res.status(500).json({ error: 'Failed to bulk update stage' });
  }
});

router.post('/leads/bulk/tags', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { ids, tags } = req.body;

    if (!Array.isArray(ids) || !Array.isArray(tags)) {
      return res.status(400).json({ error: 'ids and tags must be arrays' });
    }

    const count = await CRMStorage.bulkAddTags(ids, req.userId!, tags);

    // Log tag activities
    for (const leadId of ids) {
      for (const tag of tags) {
        await CRMStorage.logTagChange(leadId, req.userId!, 'added', tag);
      }
    }

    // Log team member activity
    await logTeamActivity(req, 'bulk_add_tags', 'leads', undefined, {
      leadCount: ids.length,
      tags: tags,
    });

    res.json({ success: true, updated: count });
  } catch (error: any) {
    logger.error('[CRM] Error bulk adding tags:', error);
    res.status(500).json({ error: 'Failed to bulk add tags' });
  }
});

router.post('/leads/bulk/assign', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { ids, assignedUserId } = req.body;

    if (!Array.isArray(ids) || !assignedUserId) {
      return res.status(400).json({ error: 'ids array and assignedUserId are required' });
    }

    const count = await CRMStorage.bulkAssign(ids, req.userId!, assignedUserId);

    // Log team member activity
    await logTeamActivity(req, 'bulk_assign_leads', 'leads', undefined, {
      leadCount: ids.length,
      assignedToUserId: assignedUserId,
    });

    res.json({ success: true, updated: count });
  } catch (error: any) {
    logger.error('[CRM] Error bulk assigning:', error);
    res.status(500).json({ error: 'Failed to bulk assign' });
  }
});

// ============================================================
// Lead Notes
// ============================================================

router.get('/leads/:leadId/notes', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { leadId } = req.params;
    const notes = await CRMStorage.getNotesByLead(leadId);
    res.json(notes);
  } catch (error: any) {
    logger.error('[CRM] Error fetching notes:', error);
    res.status(500).json({ error: 'Failed to fetch notes' });
  }
});

router.post('/leads/:leadId/notes', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { leadId } = req.params;
    const { content } = req.body;

    if (!content) {
      return res.status(400).json({ error: 'content is required' });
    }

    const note = await CRMStorage.createNote({
      leadId,
      userId: req.userId!,
      content,
    });

    // Log note activity
    await CRMStorage.logNoteAdded(leadId, req.userId!, note.id, content);

    // Log team member activity
    await logTeamActivity(req, 'add_note', 'lead', leadId, {
      noteId: note.id,
      contentPreview: content.substring(0, 100),
    });

    res.json(note);
  } catch (error: any) {
    logger.error('[CRM] Error creating note:', error);
    res.status(500).json({ error: 'Failed to create note' });
  }
});

router.patch('/notes/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { content } = req.body;

    if (!content) {
      return res.status(400).json({ error: 'content is required' });
    }

    const note = await CRMStorage.updateNote(id, req.userId!, content);

    if (!note) {
      return res.status(404).json({ error: 'Note not found' });
    }

    res.json(note);
  } catch (error: any) {
    logger.error('[CRM] Error updating note:', error);
    res.status(500).json({ error: 'Failed to update note' });
  }
});

router.delete('/notes/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const deleted = await CRMStorage.deleteNote(id, req.userId!);

    if (!deleted) {
      return res.status(404).json({ error: 'Note not found' });
    }

    // Log team member activity
    await logTeamActivity(req, 'delete_note', 'note', id);

    res.json({ success: true });
  } catch (error: any) {
    logger.error('[CRM] Error deleting note:', error);
    res.status(500).json({ error: 'Failed to delete note' });
  }
});

// ============================================================
// Lead Activities (Activity Timeline)
// ============================================================

router.get('/leads/:leadId/activities', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { leadId } = req.params;
    const activities = await CRMStorage.getActivitiesByLead(leadId, req.userId!);
    res.json(activities);
  } catch (error: any) {
    logger.error('[CRM] Error fetching activities:', error);
    res.status(500).json({ error: 'Failed to fetch activities' });
  }
});

router.post('/leads/bulk/delete', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { ids } = req.body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids must be a non-empty array' });
    }

    const deletedCount = await CRMStorage.bulkDeleteLeads(ids, req.userId!);

    // Log team member activity
    await logTeamActivity(req, 'bulk_delete_leads', 'leads', undefined, {
      deletedCount,
    });

    res.json({ deleted: deletedCount });
  } catch (error: any) {
    logger.error('[CRM] Error bulk deleting leads:', error);
    res.status(500).json({ error: 'Failed to bulk delete leads' });
  }
});

// ============================================================
// Analytics
// ============================================================

router.get('/analytics', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const analytics = await CRMStorage.getAnalytics(req.userId!);
    res.json(analytics);
  } catch (error: any) {
    logger.error('[CRM] Error fetching analytics:', error);
    res.status(500).json({ error: 'Failed to fetch analytics' });
  }
});

// ============================================================
// CSV Export
// ============================================================

router.get('/export/csv', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const leads = await CRMStorage.getAllLeads(req.userId!);
    const stages = await CRMStorage.getStagesByUser(req.userId!);
    const notes = await Promise.all(leads.map(l => CRMStorage.getNotesByLead(l.id)));

    // Create stage name lookup
    const stageNameMap = new Map<string, string>();
    for (const stage of stages) {
      stageNameMap.set(stage.id, stage.name);
    }

    // Group leads by stage
    const leadsByStage = new Map<string, typeof leads>();
    for (const lead of leads) {
      const stageName = lead.stageId ? (stageNameMap.get(lead.stageId) || lead.stage) : lead.stage;
      if (!leadsByStage.has(stageName)) {
        leadsByStage.set(stageName, []);
      }
      leadsByStage.get(stageName)!.push(lead);
    }

    // Build CSV content
    const csvRows: string[] = [];
    
    // Header row
    csvRows.push([
      'Stage',
      'First Name',
      'Last Name',
      'Phone',
      'Email',
      'Company',
      'Source Type',
      'Lead Score',
      'Sentiment',
      'AI Summary',
      'AI Next Action',
      'Has Appointment',
      'Appointment Date',
      'Has Form Submission',
      'Has Transfer',
      'Transferred To',
      'Has Callback',
      'Callback Scheduled',
      'Tags',
      'Notes',
      'Created At',
      'Updated At'
    ].map(col => `"${col}"`).join(','));

    // Data rows grouped by stage
    let leadIndex = 0;
    Array.from(leadsByStage.entries()).sort((a, b) => {
      const aStage = stages.find(s => s.name === a[0]);
      const bStage = stages.find(s => s.name === b[0]);
      return (aStage?.order || 0) - (bStage?.order || 0);
    }).forEach(([stageName, stageLeads]) => {
      for (const lead of stageLeads) {
        const leadNotes = notes[leadIndex] || [];
        const notesText = leadNotes.map(n => n.content).join(' | ');
        
        csvRows.push([
          stageName,
          lead.firstName || '',
          lead.lastName || '',
          lead.phone || '',
          lead.email || '',
          lead.company || '',
          lead.sourceType || '',
          lead.leadScore?.toString() || '',
          lead.sentiment || '',
          lead.aiSummary || '',
          lead.aiNextAction || '',
          lead.hasAppointment ? 'Yes' : 'No',
          lead.appointmentDate ? new Date(lead.appointmentDate).toISOString() : '',
          lead.hasFormSubmission ? 'Yes' : 'No',
          lead.hasTransfer ? 'Yes' : 'No',
          lead.transferredTo || '',
          lead.hasCallback ? 'Yes' : 'No',
          lead.callbackScheduled ? new Date(lead.callbackScheduled).toISOString() : '',
          (lead.tags || []).join(', '),
          notesText,
          lead.createdAt ? new Date(lead.createdAt).toISOString() : '',
          lead.updatedAt ? new Date(lead.updatedAt).toISOString() : ''
        ].map(col => `"${String(col).replace(/"/g, '""')}"`).join(','));
        
        leadIndex++;
      }
    });

    const csvContent = csvRows.join('\n');
    
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="leads-export-${new Date().toISOString().split('T')[0]}.csv"`);
    res.send(csvContent);
  } catch (error: any) {
    logger.error('[CRM] Error exporting CSV:', error);
    res.status(500).json({ error: 'Failed to export CSV' });
  }
});

// Get all unique tags
router.get('/tags', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const tags = await CRMStorage.getAllUniqueTags(req.userId!);
    res.json(tags);
  } catch (error: any) {
    logger.error('[CRM] Error fetching tags:', error);
    res.status(500).json({ error: 'Failed to fetch tags' });
  }
});

// ============================================================
// Category Preferences (Colors, Order, Sorting)
// ============================================================

router.get('/preferences', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const prefs = await CRMStorage.getOrCreateCategoryPreferences(req.userId!);
    res.json(prefs);
  } catch (error: any) {
    logger.error('[CRM] Error fetching preferences:', error);
    res.status(500).json({ error: 'Failed to fetch preferences' });
  }
});

router.patch('/preferences', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { 
      columnOrder, 
      colorOverrides, 
      columnSortPreferences,
      hideLeadsWithoutPhone,
      categoryPipelineMappings,
      hotScoreThreshold,
      warmScoreThreshold,
      hiddenCategories
    } = req.body;
    const prefs = await CRMStorage.updateCategoryPreferences(req.userId!, {
      columnOrder,
      colorOverrides,
      columnSortPreferences,
      hideLeadsWithoutPhone,
      categoryPipelineMappings,
      hotScoreThreshold,
      warmScoreThreshold,
      hiddenCategories,
    });
    res.json(prefs);
  } catch (error: any) {
    logger.error('[CRM] Error updating preferences:', error);
    res.status(500).json({ error: 'Failed to update preferences' });
  }
});

router.patch('/preferences/color/:categoryId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { categoryId } = req.params;
    const { color } = req.body;
    if (!color) {
      return res.status(400).json({ error: 'color is required' });
    }
    const prefs = await CRMStorage.updateCategoryColor(req.userId!, categoryId, color);
    res.json(prefs);
  } catch (error: any) {
    logger.error('[CRM] Error updating color:', error);
    res.status(500).json({ error: 'Failed to update color' });
  }
});

router.patch('/preferences/order', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { columnOrder } = req.body;
    if (!Array.isArray(columnOrder)) {
      return res.status(400).json({ error: 'columnOrder must be an array' });
    }
    const prefs = await CRMStorage.updateColumnOrder(req.userId!, columnOrder);
    res.json(prefs);
  } catch (error: any) {
    logger.error('[CRM] Error updating order:', error);
    res.status(500).json({ error: 'Failed to update order' });
  }
});

router.patch('/preferences/sort/:categoryId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { categoryId } = req.params;
    const { sortBy } = req.body;
    if (!['newest', 'oldest', 'score-high', 'score-low'].includes(sortBy)) {
      return res.status(400).json({ error: 'sortBy must be one of: newest, oldest, score-high, score-low' });
    }
    const prefs = await CRMStorage.updateColumnSort(req.userId!, categoryId, sortBy);
    res.json(prefs);
  } catch (error: any) {
    logger.error('[CRM] Error updating sort:', error);
    res.status(500).json({ error: 'Failed to update sort' });
  }
});

}
