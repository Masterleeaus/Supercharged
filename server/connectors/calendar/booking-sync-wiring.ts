/**
 * Builds booking calendar sync (#354) from the connector wiring. A calendar is written to only when the company
 * has enabled it, connected it, and not paused it on the connectors screen.
 */
import type { ConnectorRouteDeps } from '../admin/routes.ts';
import { connectorIsConnected } from '../admin/health-source.ts';
import type { AuditSink } from '../sdk/audit.ts';
import type { ConnectorCredentials } from '../sdk/contract.ts';
import {
  SYNCED_CALENDAR_CONNECTORS,
  createBookingCalendarSync,
  type BookingCalendarSync,
  type BookingSyncErrorCode,
  type CalendarEventLinkStore,
} from './booking-sync.ts';

type SyncWiringDeps = Pick<ConnectorRouteDeps, 'registry' | 'settings' | 'state' | 'credentials' | 'vault'> & {
  credentialsFor(companyId: string, connectorId: string): Promise<ConnectorCredentials>;
};

export function connectedCalendarLister(deps: Pick<ConnectorRouteDeps, 'registry' | 'settings' | 'state' | 'credentials' | 'vault'>) {
  const isConnected = connectorIsConnected(deps);
  return async (companyId: string): Promise<string[]> => {
    const out: string[] = [];
    for (const id of SYNCED_CALENDAR_CONNECTORS) {
      if (!deps.registry.get(id)) continue;
      if ((await deps.settings.get(companyId, id))?.enabled !== true) continue;
      if ((await deps.state.get(companyId, id)).paused) continue;
      if (!(await isConnected(companyId, id))) continue;
      out.push(id);
    }
    return out;
  };
}

export function buildBookingCalendarSync(
  deps: SyncWiringDeps,
  options: { links: CalendarEventLinkStore; audit: AuditSink; onError?(companyId: string, connectorId: string, code: BookingSyncErrorCode): void },
): BookingCalendarSync {
  return createBookingCalendarSync({
    connectedCalendars: connectedCalendarLister(deps),
    definitionFor: (id) => deps.registry.get(id)?.definition,
    credentialsFor: deps.credentialsFor,
    links: options.links,
    audit: options.audit,
    onError: options.onError,
  });
}
