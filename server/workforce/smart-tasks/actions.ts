/**
 * The allowlist of actions a Smart Task may take (#613). Users and templates pick from this list only.
 * `approval` actions never run inside a Smart Task run: the run stops at awaiting_approval and the approval ladder
 * decides. Money, refunds, payroll and customer sends are always approval, and some are not offered at all.
 */
import type { ActionSpec } from './types.ts';

export const SMART_TASK_ACTIONS: Readonly<Record<string, ActionSpec>> = Object.freeze({
  'staff_tasks.create': { risk: 'write', owner: 'platform', description: 'Raise a task for a person on the team.' },
  'escalations.create': { risk: 'write', owner: 'platform', description: 'Escalate to the owner with a summary.' },
  'notify.managers': { risk: 'write', owner: 'platform', description: 'Send an in-app notice to the company managers.' },
  'messages.draft': { risk: 'write', owner: 'platform', description: 'Save a draft message for a person to check.' },
  'reports.daily_metrics': { risk: 'read', owner: 'platform', description: 'Read yesterday\'s structured business metrics.' },
  'enquiries.find_duplicate': { risk: 'read', owner: 'platform', description: 'Look for an open enquiry from the same contact.' },
  'competencies.expiring': { risk: 'read', owner: 'workforce-capability', description: 'Ask the training module for verified credentials that expire soon.' },
  'jobs.completion_review': { risk: 'write', owner: 'business-management', description: 'Review recorded job completion and create deduplicated internal review tasks only.' },
  'invoices.overdue_summary': { risk: 'read', owner: 'business-management', description: 'Ask the business management module for overdue invoice counts and totals.' },
  'quotes.outstanding_summary': { risk: 'read', owner: 'business-management', description: 'Ask the business management module how many quotes are still waiting for a customer answer.' },
  'messages.send': { risk: 'approval', owner: 'platform', description: 'Send a customer message through the consent gate.' },
  'reminders.schedule': { risk: 'approval', owner: 'platform', description: 'Schedule a customer reminder through the consent gate.' },
  'invoices.prepare': { risk: 'approval', owner: 'business-management', description: 'Ask the business management module to prepare an invoice for approval.' },
});

export function actionSpec(action: string): ActionSpec | undefined {
  return Object.prototype.hasOwnProperty.call(SMART_TASK_ACTIONS, action) ? SMART_TASK_ACTIONS[action] : undefined;
}
