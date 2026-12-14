/**
 * Builds the bridge routes' dependencies (#359) from the connector platform's parts. Kept apart from the route
 * file so tests can build the same thing with in-memory stores.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ConnectorCredentials } from '../sdk/contract.ts';
import type { AuditSink } from '../sdk/audit.ts';
import type { ConnectorRegistry } from '../registry.ts';
import type { FetchLike } from '../providers/vendor-http.ts';
import type { LeadInboxStore } from '../leads/intake-lead-store.ts';
import { createBridgeHandler } from './inbound.ts';
import { createOutboundDispatcher } from './outbound.ts';
import { createBridgeStore, type BridgeRowStore, type BridgeSealer, type BridgeStore } from './bridge-store.ts';
import { createNativeBridgeActions, NATIVE_BRIDGE_ACTION_NAMES, NATIVE_BRIDGE_CONNECTOR_ID } from './native-actions.ts';
import { createDispatchingSink, type BridgeEventSink } from './event-bus.ts';
import type { BridgeRouteDeps } from './routes.ts';

export interface BridgeWiringOptions {
  rows: BridgeRowStore;
  box: BridgeSealer;
  leads: LeadInboxStore;
  registry: ConnectorRegistry;
  resolveCredentials(companyId: string, connectorId: string): Promise<ConnectorCredentials>;
  audit: AuditSink;
  fetch: FetchLike;
  nowSeconds?: () => number;
  routeAudit?: BridgeRouteDeps['audit'];
}

export interface BridgeWiring {
  routeDeps: BridgeRouteDeps;
  store: BridgeStore;
  sink: BridgeEventSink;
}

export function buildBridgeWiring(options: BridgeWiringOptions): BridgeWiring {
  const nowSeconds = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  const store = createBridgeStore({ rows: options.rows, box: options.box });
  const company = new AsyncLocalStorage<string>();

  const handler = createBridgeHandler({
    // The route runs the handler inside forCompany, so the lookup only ever reads that company's bridges.
    loadBridge: async (bridgeId) => {
      const companyId = company.getStore();
      return companyId ? store.load(companyId, bridgeId) : null;
    },
    registry: options.registry,
    resolveCredentials: options.resolveCredentials,
    audit: options.audit,
    nowSeconds,
    nativeActions: createNativeBridgeActions({ leads: options.leads }),
  });

  const knownActions = (connectorId: string): readonly string[] | null => {
    if (connectorId === NATIVE_BRIDGE_CONNECTOR_ID) return NATIVE_BRIDGE_ACTION_NAMES;
    const registered = options.registry.get(connectorId);
    return registered ? Object.keys(registered.definition.actions) : null;
  };

  const dispatcher = createOutboundDispatcher({ store, fetch: options.fetch, nowSeconds });
  const sink = createDispatchingSink({ dispatch: dispatcher.dispatch });

  return {
    store,
    sink,
    routeDeps: {
      handler,
      forCompany: (companyId, run) => company.run(companyId, run),
      store,
      leads: options.leads,
      knownActions,
      ...(options.routeAudit ? { audit: options.routeAudit } : {}),
    },
  };
}
