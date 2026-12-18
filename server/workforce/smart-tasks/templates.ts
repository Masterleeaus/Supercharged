/**
 * Built-in Smart Task templates (#613). A company starts from one of these; a copy is made in draft for that company.
 * Templates use only allowlisted actions, run deterministic checks first, and call a model only where the template says
 * the case needs it. Customer sends and reminders always stop for approval.
 */
import type { SmartTask, SmartTaskDefinition } from './types.ts';

const BASE = { version: '1.0.0', timeoutMs: 10 * 60_000, maxAttempts: 3 } as const;

const TEMPLATES: SmartTaskDefinition[] = [
  {
    ...BASE,
    id: 'new-enquiry-routing',
    version: '1.1.0',
    name: 'Route a new enquiry',
    objective: 'Check a new enquiry for a duplicate, resolve explicit intent without a model, classify unresolved requests only when needed, and raise a task for the right team.',
    team: 'customer-service',
    trigger: { type: 'event', event: 'message.received' },
    escalation: { action: 'staff_tasks.create' },
    steps: [
      { id: 'duplicate', kind: 'action', action: 'enquiries.find_duplicate', input: { contactRef: { fact: 'message.contactRef' } } },
      { id: 'stop-duplicate', kind: 'stop_if', when: [{ field: 'steps.duplicate.found', op: 'eq', value: true }], outcome: 'completed' },
      {
        id: 'classify',
        kind: 'ai',
        purpose: 'classify',
        instruction: 'Pick the one category that best fits this enquiry.',
        inputs: ['message.subject', 'message.preview'],
        output: { category: { enum: ['booking', 'quote', 'callback', 'complaint', 'billing', 'other'] } },
        maxTokens: 200,
        when: [{ field: 'message.category', op: 'missing' }],
        fallback: 'escalate',
      },
      {
        id: 'route',
        kind: 'action',
        action: 'staff_tasks.create',
        input: { title: { literal: 'New enquiry to follow up' }, category: { fact: 'steps.classify.category' }, givenCategory: { fact: 'message.category' }, messageRef: { fact: 'message.ref' } },
      },
    ],
  },
  {
    ...BASE,
    id: 'booking-confirmation-reminder',
    name: 'Remind a customer about a confirmed booking',
    objective: 'When a booking is confirmed, ask for approval to schedule a reminder through the consent gate.',
    team: 'operations',
    trigger: { type: 'event', event: 'booking.created' },
    conditions: [{ field: 'booking.status', op: 'eq', value: 'confirmed' }],
    escalation: { action: 'staff_tasks.create' },
    steps: [
      { id: 'reminder', kind: 'action', action: 'reminders.schedule', input: { bookingRef: { fact: 'booking.ref' }, template: { literal: 'booking-reminder' } } },
    ],
  },
  {
    ...BASE,
    id: 'daily-business-digest',
    name: 'Daily business digest',
    objective: 'Each morning, read yesterday\'s structured metrics and send the managers a short notice. No model call.',
    team: 'finance-admin',
    trigger: { type: 'schedule', every: '1d', at: '07:00' },
    escalation: { action: 'staff_tasks.create' },
    steps: [
      { id: 'metrics', kind: 'action', action: 'reports.daily_metrics' },
      {
        id: 'notify',
        kind: 'action',
        action: 'notify.managers',
        input: {
          kind: { literal: 'daily-digest' },
          jobsCompleted: { fact: 'steps.metrics.jobsCompleted' },
          newEnquiries: { fact: 'steps.metrics.newEnquiries' },
          invoicesOverdue: { fact: 'steps.metrics.invoicesOverdue' },
        },
      },
    ],
  },
  {
    ...BASE,
    id: 'overdue-invoice-check',
    name: 'Overdue invoice check',
    objective: 'Each morning, read overdue invoices and raise one task for a person when any are overdue. It never contacts customers.',
    team: 'finance-admin',
    trigger: { type: 'schedule', every: '1d', at: '09:00' },
    escalation: { action: 'escalations.create' },
    steps: [
      { id: 'overdue', kind: 'action', action: 'invoices.overdue_summary' },
      { id: 'stop-none', kind: 'stop_if', when: [{ field: 'steps.overdue.count', op: 'lte', value: 0 }], outcome: 'completed' },
      {
        id: 'task',
        kind: 'action',
        action: 'staff_tasks.create',
        input: { title: { literal: 'Overdue invoices to review' }, count: { fact: 'steps.overdue.count' } },
      },
    ],
  },
  {
    ...BASE,
    id: 'quote-follow-up',
    name: 'Quote follow-up review',
    objective: 'Each morning, count quotes sent at least three days ago that are still waiting for a customer answer, and raise one task for a person to follow them up. It never contacts customers and calls no model.',
    team: 'sales',
    trigger: { type: 'schedule', every: '1d', at: '09:30' },
    escalation: { action: 'staff_tasks.create' },
    steps: [
      { id: 'outstanding', kind: 'action', action: 'quotes.outstanding_summary' },
      { id: 'stop-none', kind: 'stop_if', when: [{ field: 'steps.outstanding.count', op: 'lte', value: 0 }], outcome: 'completed' },
      {
        id: 'task',
        kind: 'action',
        action: 'staff_tasks.create',
        input: { title: { literal: 'Quotes awaiting a customer answer' }, count: { fact: 'steps.outstanding.count' } },
      },
    ],
  },
  {
    ...BASE,
    id: 'job-completion',
    name: 'Job completion review',
    objective: 'Review canonical completion evidence and invoice readiness; record internal visit and missing-invoice review tasks without sending messages or creating invoices.',
    team: 'operations',
    trigger: { type: 'manual' },
    escalation: { action: 'escalations.create' },
    steps: [
      { id: 'review', kind: 'action', action: 'jobs.completion_review', input: { jobId: { fact: 'job.id' }, planKey: { fact: 'job.planKey' } } },
    ],
  },
  {
    ...BASE,
    id: 'credential-expiry-check',
    name: 'Staff credential expiry check',
    objective: 'Each morning, ask for verified credentials that expire soon and tell the managers. It never guesses a qualification.',
    team: 'operations',
    trigger: { type: 'schedule', every: '1d', at: '08:00' },
    escalation: { action: 'staff_tasks.create' },
    steps: [
      { id: 'expiring', kind: 'action', action: 'competencies.expiring', input: { withinDays: { literal: 30 } } },
      { id: 'stop-none', kind: 'stop_if', when: [{ field: 'steps.expiring.count', op: 'lte', value: 0 }], outcome: 'completed' },
      { id: 'notify', kind: 'action', action: 'notify.managers', input: { kind: { literal: 'credential-expiry' }, count: { fact: 'steps.expiring.count' } } },
    ],
  },
  {
    ...BASE,
    id: 'low-stock-alert',
    name: 'Low stock alert',
    objective: 'When stock on hand drops below the level set here, tell the managers. A fixed check with no model call.',
    team: 'operations',
    trigger: { type: 'threshold', metric: 'stock.on_hand', op: 'lt', value: 5, every: '1h' },
    escalation: { action: 'staff_tasks.create' },
    steps: [
      { id: 'notify', kind: 'action', action: 'notify.managers', input: { kind: { literal: 'low-stock' }, itemRef: { fact: 'item.ref' }, onHand: { fact: 'reading' } } },
    ],
  },
];

export const SMART_TASK_TEMPLATES: readonly SmartTaskDefinition[] = Object.freeze(TEMPLATES);

export function getTemplate(id: string): SmartTaskDefinition | undefined {
  return SMART_TASK_TEMPLATES.find((t) => t.id === id);
}

/** A company's own copy of a template, in draft. companyId and ownerUserId come from the verified session. */
export function instantiateTemplate(templateId: string, owner: { companyId: string; ownerUserId: string }): SmartTask {
  const template = getTemplate(templateId);
  if (!template) throw new Error(`no Smart Task template "${templateId}"`);
  if (!owner.companyId || !owner.ownerUserId) throw new Error('a Smart Task needs a company and an owner');
  return { ...structuredClone(template), companyId: owner.companyId, ownerUserId: owner.ownerUserId, state: 'draft', templateId };
}
