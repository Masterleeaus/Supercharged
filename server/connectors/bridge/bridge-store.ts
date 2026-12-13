/**
 * Bridge configuration (#359). A company admin creates a bridge for Zapier, Make or n8n; the app makes a random
 * signing secret, shows it once, and keeps it only sealed by the SecretBox. The bridge says which connector it
 * may call, which actions, and optionally an https address that receives signed events (booking.created).
 *
 * The row store is a port (memory here for tests, PostgreSQL in bridge-pg.ts). Sealing happens in this file, so
 * a row store never sees a plain secret.
 */
import { randomBytes } from 'node:crypto';
import type { BridgeConfig } from './inbound.ts';
import { isBridgeEvent, isLiveBridgeEvent, type BridgeEvent } from './events.ts';
import { validateSubscriptionUrl, type Subscription, type SubscriptionStore } from './outbound.ts';

export interface BridgeRow {
  companyId: string;
  bridgeId: string;
  label: string;
  connectorId: string;
  allowedActions: string[];
  secretSealed: string;
  keyVersion: string;
  outboundUrl: string | null;
  outboundEvents: BridgeEvent[];
  createdBy: string | null;
  createdAt: string;
}

export interface BridgeRowStore {
  insert(row: BridgeRow): Promise<void>;
  get(companyId: string, bridgeId: string): Promise<BridgeRow | null>;
  list(companyId: string): Promise<BridgeRow[]>;
  remove(companyId: string, bridgeId: string): Promise<boolean>;
  /** Bridges of one company with an outbound address that asked for this event. */
  withEvent(companyId: string, event: BridgeEvent): Promise<BridgeRow[]>;
}

/** Only the sealing half of the SecretBox. */
export interface BridgeSealer {
  sealString(plaintext: string, companyId?: string): string;
  openString(sealed: string, companyId?: string): string;
}

/** What an admin sees. Never the secret. */
export type BridgeSummary = Omit<BridgeRow, 'secretSealed' | 'keyVersion'>;

export interface NewBridgeInput {
  label: string;
  connectorId: string;
  allowedActions: string[];
  outboundUrl: string | null;
  outboundEvents: BridgeEvent[];
}

export type BridgeProblem = { path: string; message: string };

export const MAX_BRIDGES_PER_COMPANY = 20;
const BRIDGE_ID = /^[A-Za-z0-9_-]{8,64}$/;
const LABEL_MAX = 80;
const MAX_ACTIONS = 20;

export function isBridgeId(value: unknown): value is string {
  return typeof value === 'string' && BRIDGE_ID.test(value);
}

/**
 * Checks an admin's request. knownActions returns the actions a connector offers, or null when the connector is
 * not available here, so a bridge can only name actions that exist.
 */
export function validateNewBridge(
  raw: unknown,
  knownActions: (connectorId: string) => readonly string[] | null,
): { ok: true; value: NewBridgeInput } | { ok: false; errors: BridgeProblem[] } {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: [{ path: '(body)', message: 'body must be an object' }] };
  const body = raw as Record<string, unknown>;
  const errors: BridgeProblem[] = [];
  const allowedKeys = new Set(['label', 'connectorId', 'allowedActions', 'outboundUrl', 'outboundEvents']);
  for (const key of Object.keys(body)) if (!allowedKeys.has(key)) errors.push({ path: key, message: 'unknown field' });

  const label = typeof body.label === 'string' ? body.label.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
  if (label.length === 0 || label.length > LABEL_MAX) errors.push({ path: 'label', message: `label is required, ${LABEL_MAX} characters or fewer` });

  const connectorId = typeof body.connectorId === 'string' ? body.connectorId : '';
  const offered = connectorId ? knownActions(connectorId) : null;
  if (!offered) errors.push({ path: 'connectorId', message: 'connector is not available' });

  const actions = body.allowedActions;
  if (!Array.isArray(actions) || actions.length === 0 || actions.length > MAX_ACTIONS || !actions.every((a) => typeof a === 'string')) {
    errors.push({ path: 'allowedActions', message: `list 1 to ${MAX_ACTIONS} actions` });
  } else if (offered) {
    for (const action of actions) if (!offered.includes(action)) errors.push({ path: 'allowedActions', message: `"${action}" is not an action of this connector` });
  }

  let outboundUrl: string | null = null;
  if (body.outboundUrl !== undefined && body.outboundUrl !== null && body.outboundUrl !== '') {
    if (typeof body.outboundUrl !== 'string') errors.push({ path: 'outboundUrl', message: 'outboundUrl must be text' });
    else {
      const checked = validateSubscriptionUrl(body.outboundUrl);
      if (checked.ok === false) errors.push({ path: 'outboundUrl', message: checked.reason });
      else outboundUrl = body.outboundUrl;
    }
  }
  const eventsRaw = body.outboundEvents ?? [];
  const events: BridgeEvent[] = [];
  if (!Array.isArray(eventsRaw)) errors.push({ path: 'outboundEvents', message: 'outboundEvents must be a list' });
  else {
    for (const event of eventsRaw) {
      if (isLiveBridgeEvent(event)) {
        if (!events.includes(event)) events.push(event);
      } else if (isBridgeEvent(event)) {
        errors.push({ path: 'outboundEvents', message: `"${event}" is not available yet: Supercharged does not raise it` });
      } else errors.push({ path: 'outboundEvents', message: `unknown event "${String(event)}"` });
    }
  }
  if (events.length > 0 && outboundUrl === null) errors.push({ path: 'outboundUrl', message: 'an https address is required to receive events' });

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { label, connectorId, allowedActions: [...new Set(actions as string[])], outboundUrl, outboundEvents: events } };
}

function summary(row: BridgeRow): BridgeSummary {
  const { secretSealed: _s, keyVersion: _k, ...rest } = row;
  return { ...rest, allowedActions: [...rest.allowedActions], outboundEvents: [...rest.outboundEvents] };
}

export interface BridgeStore extends SubscriptionStore {
  create(companyId: string, input: NewBridgeInput, actorId: string | null): Promise<{ bridge: BridgeSummary; secret: string }>;
  list(companyId: string): Promise<BridgeSummary[]>;
  remove(companyId: string, bridgeId: string): Promise<boolean>;
  /** The bridge with its opened secret, for the inbound handler. Null when missing or the secret cannot be opened. */
  load(companyId: string, bridgeId: string): Promise<BridgeConfig | null>;
}

export class BridgeLimitError extends Error {
  constructor() {
    super('bridge_limit_reached');
    this.name = 'BridgeLimitError';
  }
}

export function createBridgeStore(options: { rows: BridgeRowStore; box: BridgeSealer; now?: () => Date }): BridgeStore {
  const { rows, box } = options;
  const now = options.now ?? (() => new Date());

  function open(row: BridgeRow): string | null {
    try {
      return box.openString(row.secretSealed, row.companyId);
    } catch {
      return null;
    }
  }

  return {
    async create(companyId, input, actorId) {
      const existing = await rows.list(companyId);
      if (existing.length >= MAX_BRIDGES_PER_COMPANY) throw new BridgeLimitError();
      const secret = randomBytes(32).toString('base64url');
      const sealed = box.sealString(secret, companyId);
      const row: BridgeRow = {
        companyId,
        bridgeId: `br_${randomBytes(12).toString('base64url')}`,
        label: input.label,
        connectorId: input.connectorId,
        allowedActions: [...input.allowedActions],
        secretSealed: sealed,
        keyVersion: sealed.split(':')[0],
        outboundUrl: input.outboundUrl,
        outboundEvents: [...input.outboundEvents],
        createdBy: actorId,
        createdAt: now().toISOString(),
      };
      await rows.insert(row);
      return { bridge: summary(row), secret };
    },
    async list(companyId) {
      return (await rows.list(companyId)).map(summary);
    },
    async remove(companyId, bridgeId) {
      if (!isBridgeId(bridgeId)) return false;
      return rows.remove(companyId, bridgeId);
    },
    async load(companyId, bridgeId) {
      if (!isBridgeId(bridgeId)) return null;
      const row = await rows.get(companyId, bridgeId);
      if (!row) return null;
      const secret = open(row);
      if (secret === null) return null;
      return { bridgeId: row.bridgeId, companyId: row.companyId, connectorId: row.connectorId, allowedActions: [...row.allowedActions], secret };
    },
    async subscribersFor(companyId, event) {
      const out: Subscription[] = [];
      for (const row of await rows.withEvent(companyId, event)) {
        const secret = open(row);
        if (secret === null || row.outboundUrl === null) continue;
        out.push({ bridgeId: row.bridgeId, companyId: row.companyId, url: row.outboundUrl, secret, events: [...row.outboundEvents], active: true });
      }
      return out;
    },
  };
}

export function createMemoryBridgeRowStore(): BridgeRowStore {
  const rows: BridgeRow[] = [];
  const copy = (r: BridgeRow): BridgeRow => ({ ...r, allowedActions: [...r.allowedActions], outboundEvents: [...r.outboundEvents] });
  return {
    async insert(row) {
      rows.push(copy(row));
    },
    async get(companyId, bridgeId) {
      const row = rows.find((r) => r.companyId === companyId && r.bridgeId === bridgeId);
      return row ? copy(row) : null;
    },
    async list(companyId) {
      return rows.filter((r) => r.companyId === companyId).map(copy);
    },
    async remove(companyId, bridgeId) {
      const index = rows.findIndex((r) => r.companyId === companyId && r.bridgeId === bridgeId);
      if (index < 0) return false;
      rows.splice(index, 1);
      return true;
    },
    async withEvent(companyId, event) {
      return rows.filter((r) => r.companyId === companyId && r.outboundUrl !== null && r.outboundEvents.includes(event)).map(copy);
    },
  };
}
