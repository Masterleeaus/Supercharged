/**
 * Outbound bridge events (#359). Code that creates a booking calls emitBridgeEvent; when bridges are set up the
 * event goes, signed, to every bridge of that company that asked for it. Fire and forget: an event can never
 * fail or slow the booking that raised it, and nothing is sent until the bridge wiring installs a sink.
 *
 * Event data must hold business fields only, never secrets or credentials.
 */
import { randomUUID } from 'node:crypto';
import type { HttpClient } from '../../modules/chatbot/contracts/http.ts';
import type { FetchLike } from '../providers/vendor-http.ts';
import type { BridgeEvent } from './events.ts';
import type { DeliveryOutcome, OutboundEvent } from './outbound.ts';

export type BridgeEventSink = (companyId: string, event: BridgeEvent, data: Record<string, unknown>) => Promise<void>;

let sink: BridgeEventSink | null = null;

export function setBridgeEventSink(next: BridgeEventSink | null): void {
  sink = next;
}

/** Never throws and never waits. A no-op until bridges are wired. */
export function emitBridgeEvent(companyId: string, event: BridgeEvent, data: Record<string, unknown>): void {
  const current = sink;
  if (!current) return;
  try {
    void current(companyId, event, data).catch(() => undefined);
  } catch {
    // A sink that throws synchronously is ignored the same way.
  }
}

export function createDispatchingSink(deps: {
  dispatch(event: OutboundEvent): Promise<DeliveryOutcome[]>;
  onOutcomes?(companyId: string, event: BridgeEvent, outcomes: DeliveryOutcome[]): void;
  newId?: () => string;
  now?: () => Date;
}): BridgeEventSink {
  const newId = deps.newId ?? randomUUID;
  const now = deps.now ?? (() => new Date());
  return async (companyId, event, data) => {
    const outcomes = await deps.dispatch({ id: newId(), event, companyId, occurredAt: now().toISOString(), data });
    deps.onOutcomes?.(companyId, event, outcomes);
  };
}

const NULL_BODY_STATUS = new Set([101, 204, 205, 304]);

/**
 * Adapts the pinned HttpClient (which refuses private and internal addresses) to the fetch shape the outbound
 * dispatcher takes. Redirects are not followed, so a destination cannot bounce a delivery somewhere internal.
 */
export function pinnedFetch(http: HttpClient, timeoutMs = 5_000): FetchLike {
  return async (url, init) => {
    const headers: Record<string, string> = {};
    new Headers(init.headers ?? {}).forEach((value, key) => {
      headers[key] = value;
    });
    const method = (init.method ?? 'POST').toUpperCase();
    if (method !== 'POST') throw new TypeError('bridge deliveries are POST only');
    const response = await http({
      method: 'POST',
      url,
      headers,
      body: typeof init.body === 'string' ? init.body : '',
      timeoutMs,
      redirect: 'manual',
    });
    return new Response(NULL_BODY_STATUS.has(response.status) ? null : response.body, { status: response.status, headers: response.headers });
  };
}
