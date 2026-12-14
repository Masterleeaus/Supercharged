'use strict';
/**
 * ============================================================
 * © 2025 Titan Zero Private Limited
 * Original Author: BTPL Engineering Team
 * Website: https://diploy.in
 * Contact: cs@diploy.in
 *
 * Licensed under the MIT License. See the LICENSE file at the repository root.
 * Copyright (c) Titan Zero.
 * ============================================================
 */
import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@shared/schema";
import { logger } from './utils/logger.ts';
import { resolveAuthPoolMode } from './auth/auth-pool-mode.ts';

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

// Log the database URL (safe/masked) on startup
if (process.env.DATABASE_URL) {
  const maskedUrl = process.env.DATABASE_URL.replace(/:[^:]+@/, ':****@');
  logger.info(`🔌 [DB Pool] Initialized connection to: ${maskedUrl}`);
} else {
  logger.error(`🔌 [DB Pool] DATABASE_URL is not set!`);
}

pool.on('error', (err) => {
  logger.error('[DB Pool] Idle client error:', err.message);
});

export const db = drizzle(pool, { schema });

// #471 phase 5: login secrets (password hashes, emailed codes, refresh tokens) go through
// server/auth/credential-store.ts on this pool. When AUTH_DATABASE_URL is set it is a separate
// connection, meant for a database role that alone can read the `auth` schema. When it is not set,
// the main pool is used, so nothing changes until the role and schema exist.
function createAuthPool(): Pool {
  const mode = resolveAuthPoolMode(process.env);
  if (mode.kind === 'shared') {
    logger.info('[DB Pool] AUTH_DATABASE_URL not set; login secrets use the main pool');
    return pool;
  }
  const authUrl = mode.url;
  const authPoolInstance = new Pool({
    connectionString: authUrl,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
  logger.info(`[DB Pool] Login secrets use a separate connection${mode.isolated ? ' (isolated mode)' : ''}: ${authUrl.replace(/:[^:]+@/, ':****@')}`);
  authPoolInstance.on('error', (err) => {
    logger.error('[DB Pool] Idle auth client error:', err.message);
  });
  return authPoolInstance;
}

export const authPool = createAuthPool();
