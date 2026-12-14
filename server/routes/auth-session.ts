// Issues a signed-in session (#471): a short access token, a refresh token stored hashed with the active
// company, and the HttpOnly refresh cookie. Shared by password login and by the two-step check, so both
// finish the same way.

import type { Request, Response } from "express";
import type { User } from "@shared/schema";
import {
  createRefreshTokenData,
  generateShortAccessToken,
  setRefreshTokenCookie,
  AUTH_CONSTANTS,
} from "../middleware/auth";
import { resolveLoginCompany } from "./auth-company-routes";
import { ensureFirstCompany } from "./first-company";
import { logger } from "../utils/logger";
import type { RouteContext } from "./common";

export interface LoginSessionBody {
  user: { id: string; email: string; name: string; role: string; credits: number; planType: string };
  token: string;
  expiresIn: number;
}

export async function issueLoginSession(
  ctx: Pick<RouteContext, "db" | "credentials">,
  req: Request,
  res: Response,
  user: User,
): Promise<LoginSessionBody> {
  const { db, credentials } = ctx;
  // #471 phase 2: the active company comes from the user's memberships.
  let activeCompanyId = await resolveLoginCompany(db, user);
  if (!activeCompanyId) {
    // #697: an account with no company gets its own, as owner, before the session is issued.
    // A failure here must not lock the person out: they sign in with no company, as before #697.
    try {
      const first = await ensureFirstCompany(db, user.id, req);
      if (first.status === "created" || first.status === "existing") activeCompanyId = first.companyId;
    } catch (error) {
      logger.error(`Sign-in: could not create the first company for user ${user.id}`, error, "Auth");
    }
  }
  const accessToken = generateShortAccessToken(user.id, user.role, activeCompanyId);

  const userAgent = req.headers["user-agent"] || undefined;
  const ipAddress = req.ip || req.socket?.remoteAddress || undefined;
  const refreshTokenData = createRefreshTokenData(user.id, userAgent, ipAddress);

  await credentials.createRefreshToken({
    userId: user.id,
    token: refreshTokenData.hashedToken,
    expiresAt: refreshTokenData.expiresAt,
    userAgent: refreshTokenData.userAgent,
    ipAddress: refreshTokenData.ipAddress,
    lastUsedAt: new Date(),
    companyId: activeCompanyId,
  });

  // Refresh token as an HttpOnly cookie (XSS-safe).
  setRefreshTokenCookie(res, refreshTokenData.token);

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      credits: user.credits,
      planType: user.planType,
    },
    token: accessToken,
    expiresIn: AUTH_CONSTANTS.ACCESS_TOKEN_EXPIRY_MINUTES * 60,
  };
}
