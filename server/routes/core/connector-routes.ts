import type { Express, RequestHandler } from "express";
import { authenticateToken, requireRole } from "../../middleware/auth";
import { requireCompanyScope } from "../../middleware/company-scope";
import { pool } from "../../db";
import type { TenantPool } from "../../infrastructure/database/tenant-context";
import { logAuditEvent } from "../../services/audit-log";
import { logger } from "../../utils/logger";
import { createPinnedHttpClient } from "../../modules/chatbot/knowledge/pinned-http.ts";
import { systemWebhookResolver } from "../../modules/chatbot/events/ssrf.ts";
import { createConnectorAdminRouter } from "../../connectors/admin/routes.ts";
import { createCompanyHealthLister, setCompanyHealthLister } from "../../connectors/admin/health-source.ts";
import { buildConnectorRouteDeps, connectorsEnabled, createConnectorAuditSink } from "../../connectors/wiring.ts";
import { createBridgeRouter } from "../../connectors/bridge/routes.ts";
import { createBridgeInboundRouter } from "../../connectors/bridge/inbound-route.ts";
import { buildBridgeWiring } from "../../connectors/bridge/wiring.ts";
import { createPostgresBridgeRowStore } from "../../connectors/bridge/bridge-pg.ts";
import { pinnedFetch, setBridgeEventSink } from "../../connectors/bridge/event-bus.ts";
import { createPostgresLeadInboxStore } from "../../connectors/leads/intake-lead-pg.ts";
import { setLeadInbox } from "../../connectors/leads/lead-capture.ts";
import { buildBookingCalendarSync } from "../../connectors/calendar/booking-sync-wiring.ts";
import { createPostgresCalendarEventLinks } from "../../connectors/calendar/booking-sync-pg.ts";
import { setBookingCalendarSync } from "../../connectors/calendar/booking-sync-hook.ts";

/**
 * Connector admin API (#351, #353). Off unless CONNECTORS_ENABLED is on. Admin only, company from the verified
 * session. When it is off, or the database or secret keyring is missing, nothing is mounted and the app page
 * reports that connectors are not set up.
 *
 * The pool is only handed to createPostgresConnectorStores, which runs every query inside withTenant() for the
 * signed-in company, so row-level security applies.
 */
export function registerConnectorRoutes(app: Express): void {
  if (!connectorsEnabled()) return;
  try {
    const deps = buildConnectorRouteDeps({
      pool: pool as unknown as TenantPool,
      repoRoot: process.cwd(),
      http: createPinnedHttpClient({ resolve: systemWebhookResolver, maxBodyBytes: 1_048_576 }),
      fetch: globalThis.fetch.bind(globalThis),
      audit: createConnectorAuditSink(logAuditEvent),
    });
    if (!deps) return;
    // The internal MCP tool connectors.health (#383) reads the same rows as the admin screen.
    setCompanyHealthLister(createCompanyHealthLister(deps));
    // Confirmed and cancelled bookings go to the company's connected Google or Outlook calendar (#354).
    setBookingCalendarSync(buildBookingCalendarSync(deps, {
      links: createPostgresCalendarEventLinks({ pool: pool as unknown as TenantPool }),
      audit: createConnectorAuditSink(logAuditEvent),
      onError: (_companyId, connectorId, code) => logger.warn("Booking calendar sync failed", { connectorId, code }),
    }));
    app.use(createConnectorAdminRouter(deps, {
      authenticate: authenticateToken as unknown as RequestHandler,
      requireAdmin: requireRole("admin") as unknown as RequestHandler,
      requireCompanyScope: requireCompanyScope(),
    }));

    // Zapier, Make and n8n bridges (#359). The inbound address takes signed requests only; the rest is admin only.
    const http = createPinnedHttpClient({ resolve: systemWebhookResolver, maxBodyBytes: 65_536 });
    const leadInbox = createPostgresLeadInboxStore({ pool: pool as unknown as TenantPool });
    const bridges = buildBridgeWiring({
      rows: createPostgresBridgeRowStore({ pool: pool as unknown as TenantPool }),
      box: deps.box,
      leads: leadInbox,
      registry: deps.registry,
      resolveCredentials: deps.credentialsFor,
      audit: createConnectorAuditSink(logAuditEvent),
      fetch: pinnedFetch(http),
      routeAudit: (entry) => logAuditEvent({
        action: "connector_bridge.changed",
        resourceType: "connector_bridge",
        resourceId: entry.bridgeId,
        metadata: { companyId: entry.companyId, change: entry.change, actorId: entry.actorId },
      }),
    });
    // The admin routes in this router name these guards on every route; the inbound address is signed only.
    app.use(createBridgeRouter(bridges.routeDeps, {
      authenticate: authenticateToken as unknown as RequestHandler,
      requireAdmin: requireRole("admin") as unknown as RequestHandler,
      requireCompanyScope: requireCompanyScope(),
    }));
    // Public, signed requests only (owner approved 2026-12-13, #359). See inbound-route.ts.
    app.use(createBridgeInboundRouter(bridges.routeDeps));
    setBridgeEventSink(bridges.sink);
    // Widget bookings and Google Business Profile enquiries land in the same lead inbox (#358).
    setLeadInbox(leadInbox);
    logger.info(`[Connectors] admin API mounted, ${deps.registry.registered().length} connector(s) registered, ${deps.oauthConfigured.size} with OAuth`);
  } catch (error) {
    // A missing or bad secret keyring must not stop the server. The connectors stay off.
    logger.error(`[Connectors] not mounted: ${error instanceof Error ? error.name : "error"}`);
  }
}
