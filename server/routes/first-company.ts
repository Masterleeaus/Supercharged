// Gives an account with no company its own company, as owner (issue #697). Rules and SQL:
// ./first-company-store.ts. Used by registration and by every sign-in, so accounts created before this
// change, or whose registration stopped half way, get their company the next time they sign in.

import type { Request } from "express";
import type { RouteContext } from "./common";
import { createFirstCompany, type FirstCompanyResult } from "./first-company-store";
import type { QueryClient } from "./company-membership-store";
import { logger } from "../utils/logger";

export async function ensureFirstCompany(
  db: RouteContext["db"],
  userId: string,
  req: Pick<Request, "headers" | "ip" | "socket">,
  companyName?: string | null,
): Promise<FirstCompanyResult> {
  const client = await db.$client.connect();
  try {
    const result = await createFirstCompany(client as unknown as QueryClient, {
      userId,
      companyName,
      ipAddress: req.ip || req.socket?.remoteAddress || null,
      userAgent: typeof req.headers?.["user-agent"] === "string" ? req.headers["user-agent"] : null,
    });
    if (result.status === "created") {
      logger.info(`First company ${result.companyId} created for user ${userId}, who owns it`, undefined, "Auth");
    }
    return result;
  } finally {
    client.release();
  }
}
