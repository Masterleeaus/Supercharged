import type { Express, Response } from "express";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import { z } from "zod";
import { pool } from "../../db";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PoolClient } from "pg";
import { withTenant } from "../../infrastructure/database/tenant-context";
import { clients, properties } from "@shared/schema";
import { authenticateToken, type AuthRequest } from "../../middleware/auth";
import { getCompanyScope, CompanyScopeError } from "../../middleware/company-scope";
import { logger } from "../../utils/logger";

const clientInput = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(320).or(z.literal("")).nullable().optional(),
  phone: z.string().trim().max(50).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
}).strict();

const clientPatch = clientInput.partial().refine((value) => Object.keys(value).length > 0, {
  message: "At least one client field is required",
});

const propertyInput = z.object({
  name: z.string().trim().max(200).nullable().optional(),
  address: z.string().trim().min(1).max(500),
  city: z.string().trim().max(120).nullable().optional(),
  state: z.string().trim().max(120).nullable().optional(),
  zip: z.string().trim().max(30).nullable().optional(),
  notes: z.string().trim().max(5000).nullable().optional(),
}).strict();

const propertyPatch = propertyInput.partial().refine((value) => Object.keys(value).length > 0, {
  message: "At least one property field is required",
});

function companyIdFor(req: AuthRequest, res: Response): string | null {
  try {
    return getCompanyScope(req);
  } catch (error) {
    if (error instanceof CompanyScopeError) {
      res.status(403).json({ error: "Company scope required" });
      return null;
    }
    throw error;
  }
}

export function registerClientRoutes(app: Express): void {
  // Customer master records. This is deliberately separate from /api/contacts,
  // which stores campaign contacts and is not the business customer directory.
  app.get("/api/desk/clients", authenticateToken, async (req: AuthRequest, res: Response) => {
    const companyId = companyIdFor(req, res);
    if (!companyId) return;
    try {
      const respond = await withTenant(pool, companyId, async (connection) => {
        const tx = drizzle(connection as unknown as PoolClient);
        const term = typeof req.query.search === "string" ? req.query.search.trim() : "";
        const where = term
          ? and(eq(clients.companyId, companyId), or(ilike(clients.name, `%${term}%`), ilike(clients.email, `%${term}%`), ilike(clients.phone, `%${term}%`)))
          : eq(clients.companyId, companyId);
        const rows = await tx.select().from(clients).where(where).orderBy(desc(clients.updatedAt)).limit(100);
        return () => res.json({ data: rows });
      });
      respond();
    } catch (error) {
      logger.error("[Desk Clients] Failed to list clients:", error);
      res.status(500).json({ error: "Failed to list clients" });
    }
  });

  app.post("/api/desk/clients", authenticateToken, async (req: AuthRequest, res: Response) => {
    const companyId = companyIdFor(req, res);
    if (!companyId) return;
    const parsed = clientInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid client", details: parsed.error.issues });
    try {
      const respond = await withTenant(pool, companyId, async (connection) => {
        const tx = drizzle(connection as unknown as PoolClient);
        const [client] = await tx.insert(clients).values({
          companyId,
          name: parsed.data.name,
          email: parsed.data.email || null,
          phone: parsed.data.phone || null,
          notes: parsed.data.notes || null,
        }).returning();
        return () => res.status(201).json({ data: client });
      });
      respond();
    } catch (error) {
      logger.error("[Desk Clients] Failed to create client:", error);
      res.status(500).json({ error: "Failed to create client" });
    }
  });

  app.get("/api/desk/clients/:clientId", authenticateToken, async (req: AuthRequest, res: Response) => {
    const companyId = companyIdFor(req, res);
    if (!companyId) return;
    try {
      const respond = await withTenant(pool, companyId, async (connection) => {
        const tx = drizzle(connection as unknown as PoolClient);
        const [client] = await tx.select().from(clients).where(and(
          eq(clients.id, req.params.clientId),
          eq(clients.companyId, companyId),
        )).limit(1);
        if (!client) return () => res.status(404).json({ error: "Client not found" });
        const clientProperties = await tx.select().from(properties).where(and(
          eq(properties.clientId, client.id),
          eq(properties.companyId, companyId),
        )).orderBy(desc(properties.updatedAt));
        return () => res.json({ data: { ...client, properties: clientProperties } });
      });
      respond();
    } catch (error) {
      logger.error("[Desk Clients] Failed to fetch client:", error);
      res.status(500).json({ error: "Failed to fetch client" });
    }
  });

  app.patch("/api/desk/clients/:clientId", authenticateToken, async (req: AuthRequest, res: Response) => {
    const companyId = companyIdFor(req, res);
    if (!companyId) return;
    const parsed = clientPatch.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid client update", details: parsed.error.issues });
    try {
      const respond = await withTenant(pool, companyId, async (connection) => {
        const tx = drizzle(connection as unknown as PoolClient);
        const [client] = await tx.update(clients).set({
          ...parsed.data,
          updatedAt: new Date(),
        }).where(and(
          eq(clients.id, req.params.clientId),
          eq(clients.companyId, companyId),
        )).returning();
        if (!client) return () => res.status(404).json({ error: "Client not found" });
        return () => res.json({ data: client });
      });
      respond();
    } catch (error) {
      logger.error("[Desk Clients] Failed to update client:", error);
      res.status(500).json({ error: "Failed to update client" });
    }
  });

  app.delete("/api/desk/clients/:clientId", authenticateToken, async (req: AuthRequest, res: Response) => {
    const companyId = companyIdFor(req, res);
    if (!companyId) return;
    try {
      const respond = await withTenant(pool, companyId, async (connection) => {
        const tx = drizzle(connection as unknown as PoolClient);
        const [client] = await tx.delete(clients).where(and(
          eq(clients.id, req.params.clientId),
          eq(clients.companyId, companyId),
        )).returning({ id: clients.id });
        if (!client) return () => res.status(404).json({ error: "Client not found" });
        return () => res.json({ success: true });
      });
      respond();
    } catch (error) {
      // Work orders and financial records intentionally restrict deletion of referenced clients.
      logger.error("[Desk Clients] Failed to delete client:", error);
      res.status(409).json({ error: "Client is in use and cannot be deleted" });
    }
  });

  app.get("/api/desk/clients/:clientId/properties", authenticateToken, async (req: AuthRequest, res: Response) => {
    const companyId = companyIdFor(req, res);
    if (!companyId) return;
    try {
      const respond = await withTenant(pool, companyId, async (connection) => {
        const tx = drizzle(connection as unknown as PoolClient);
        const [client] = await tx.select({ id: clients.id }).from(clients).where(and(
          eq(clients.id, req.params.clientId),
          eq(clients.companyId, companyId),
        )).limit(1);
        if (!client) return () => res.status(404).json({ error: "Client not found" });
        const rows = await tx.select().from(properties).where(and(
          eq(properties.clientId, client.id),
          eq(properties.companyId, companyId),
        )).orderBy(desc(properties.updatedAt));
        return () => res.json({ data: rows });
      });
      respond();
    } catch (error) {
      logger.error("[Desk Clients] Failed to list properties:", error);
      res.status(500).json({ error: "Failed to list properties" });
    }
  });

  app.post("/api/desk/clients/:clientId/properties", authenticateToken, async (req: AuthRequest, res: Response) => {
    const companyId = companyIdFor(req, res);
    if (!companyId) return;
    const parsed = propertyInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid property", details: parsed.error.issues });
    try {
      const respond = await withTenant(pool, companyId, async (connection) => {
        const tx = drizzle(connection as unknown as PoolClient);
        const [client] = await tx.select({ id: clients.id }).from(clients).where(and(
          eq(clients.id, req.params.clientId),
          eq(clients.companyId, companyId),
        )).limit(1);
        if (!client) return () => res.status(404).json({ error: "Client not found" });
        const [property] = await tx.insert(properties).values({
          companyId,
          clientId: client.id,
          name: parsed.data.name || null,
          address: parsed.data.address,
          city: parsed.data.city || null,
          state: parsed.data.state || null,
          zip: parsed.data.zip || null,
          notes: parsed.data.notes || null,
        }).returning();
        return () => res.status(201).json({ data: property });
      });
      respond();
    } catch (error) {
      logger.error("[Desk Clients] Failed to create property:", error);
      res.status(500).json({ error: "Failed to create property" });
    }
  });

  app.patch("/api/desk/clients/:clientId/properties/:propertyId", authenticateToken, async (req: AuthRequest, res: Response) => {
    const companyId = companyIdFor(req, res);
    if (!companyId) return;
    const parsed = propertyPatch.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid property update", details: parsed.error.issues });
    try {
      const respond = await withTenant(pool, companyId, async (connection) => {
        const tx = drizzle(connection as unknown as PoolClient);
        const [property] = await tx.update(properties).set({
          ...parsed.data,
          updatedAt: new Date(),
        }).where(and(
          eq(properties.id, req.params.propertyId),
          eq(properties.clientId, req.params.clientId),
          eq(properties.companyId, companyId),
        )).returning();
        if (!property) return () => res.status(404).json({ error: "Property not found" });
        return () => res.json({ data: property });
      });
      respond();
    } catch (error) {
      logger.error("[Desk Clients] Failed to update property:", error);
      res.status(500).json({ error: "Failed to update property" });
    }
  });

  app.delete("/api/desk/clients/:clientId/properties/:propertyId", authenticateToken, async (req: AuthRequest, res: Response) => {
    const companyId = companyIdFor(req, res);
    if (!companyId) return;
    try {
      const respond = await withTenant(pool, companyId, async (connection) => {
        const tx = drizzle(connection as unknown as PoolClient);
        const [property] = await tx.delete(properties).where(and(
          eq(properties.id, req.params.propertyId),
          eq(properties.clientId, req.params.clientId),
          eq(properties.companyId, companyId),
        )).returning({ id: properties.id });
        if (!property) return () => res.status(404).json({ error: "Property not found" });
        return () => res.json({ success: true });
      });
      respond();
    } catch (error) {
      logger.error("[Desk Clients] Failed to delete property:", error);
      res.status(500).json({ error: "Failed to delete property" });
    }
  });
}
