/**
 * Outbound event catalogue for the bridge (#359). A bridge may subscribe only to these events.
 * Delivery itself (queueing, retries, subscription storage) is not in this module.
 */
export const BRIDGE_EVENTS = [
  'booking.created',
  'job.completed',
  'quote.accepted',
  'invoice.paid',
  'message.received',
] as const;
export type BridgeEvent = (typeof BRIDGE_EVENTS)[number];

/**
 * Events Supercharged raises today. job.completed, quote.accepted and invoice.paid stay in the
 * catalogue for the job system, but Supercharged has no jobs, quotes or customer invoices yet, so a
 * bridge cannot subscribe to them: it would wait for events that never come.
 */
export const LIVE_BRIDGE_EVENTS: readonly BridgeEvent[] = ['booking.created', 'message.received'];

export function isLiveBridgeEvent(value: unknown): value is BridgeEvent {
  return typeof value === 'string' && (LIVE_BRIDGE_EVENTS as readonly string[]).includes(value);
}

export function isBridgeEvent(value: unknown): value is BridgeEvent {
  return typeof value === 'string' && (BRIDGE_EVENTS as readonly string[]).includes(value);
}
