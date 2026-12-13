// Durable contact consent for the pre-send gate (issue #553).
//
// A consent store records opt-ins and opt-outs per company, channel and address, and builds the
// Contact the gate checks (handles, consent events, timezone). Addresses are normalised the same way
// the gate and the suppression list normalise them, so a record always matches the address checked.
//
// createInMemoryConsentStore is for tests and local runs. Production uses createConsentStore over the
// PostgreSQL persistence in consent-store-postgres.ts (table comms_consent_events, migration 0033).

import { CHANNELS, handleForChannel, isValidTimezone, type Channel, type ConsentSource, type Contact } from './consent.ts';
import { normaliseAddress } from './suppression.ts';

export type ConsentAction = 'opt_in' | 'opt_out';

export interface ConsentRecordInput {
  companyId: string;
  /** 'all' is accepted for an opt_out only. */
  channel: Channel | 'all';
  address: string;
  action: ConsentAction;
  source: ConsentSource;
  /** When the person gave or withdrew consent. Defaults to the store clock. */
  at?: Date;
  /** The person's IANA timezone, when known. Quiet hours are read in it. */
  timezone?: string | null;
}

export interface StoredConsentEvent {
  channel: Channel | 'all';
  action: ConsentAction;
  source: ConsentSource;
  timezone: string | null;
  at: Date;
}

export interface ConsentWrite {
  companyId: string;
  channel: Channel | 'all';
  address: string;
  action: ConsentAction;
  source: ConsentSource;
  timezone: string | null;
  at: Date;
}

/** Storage port. Every call is scoped to one company. */
export interface ConsentPersistence {
  append(event: ConsentWrite): Promise<void>;
  /** Events for this address on this channel and on 'all'. */
  load(companyId: string, channel: Channel, address: string): Promise<StoredConsentEvent[]>;
}

export interface ConsentStore {
  record(input: ConsentRecordInput): Promise<void>;
  /** The Contact for the gate, or null when no event exists for the address. */
  loadContact(companyId: string, channel: Channel, address: string): Promise<Contact | null>;
}

const SOURCES: readonly ConsentSource[] = ['contact', 'staff', 'import', 'system'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isChannel(value: unknown): value is Channel {
  return typeof value === 'string' && (CHANNELS as readonly string[]).includes(value);
}

function requireCompany(companyId: unknown): string {
  if (typeof companyId !== 'string' || !UUID_RE.test(companyId)) throw new TypeError('consent: company id must be a uuid');
  return companyId;
}

function normaliseAnyAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw.includes('@')) return normaliseAddress('email', raw);
  return normaliseAddress('sms', raw) ?? normaliseAddress('telegram', raw);
}

/** Validates and normalises a record. Throws TypeError with a fixed message; no address is echoed. */
export function toConsentWrite(input: ConsentRecordInput, now: () => Date): ConsentWrite {
  if (!input || typeof input !== 'object') throw new TypeError('consent: record required');
  const companyId = requireCompany(input.companyId);
  const { channel, action, source } = input;
  if (action !== 'opt_in' && action !== 'opt_out') throw new TypeError('consent: action must be opt_in or opt_out');
  if (!SOURCES.includes(source)) throw new TypeError('consent: unknown source');
  if (channel === 'all') {
    if (action !== 'opt_out') throw new TypeError("consent: channel 'all' is for opt_out only");
  } else if (!isChannel(channel)) {
    throw new TypeError('consent: unknown channel');
  }
  // An 'all' opt-out is stored against the address in the form the address itself takes:
  // an email, else a phone number, else a handle.
  const address = channel === 'all' ? normaliseAnyAddress(input.address) : normaliseAddress(channel, input.address);
  if (address === null) throw new TypeError('consent: invalid address');
  const at = input.at ?? now();
  if (!(at instanceof Date) || !Number.isFinite(at.getTime())) throw new TypeError('consent: invalid time');
  const timezone = input.timezone == null ? null : isValidTimezone(input.timezone) ? input.timezone : null;
  return { companyId, channel, address, action, source, timezone, at };
}

/** Builds the gate's Contact from stored events. The newest valid timezone wins. */
export function contactFromEvents(channel: Channel, address: string, events: StoredConsentEvent[]): Contact | null {
  if (events.length === 0) return null;
  let timezone: string | null = null;
  let tzAt = -Infinity;
  for (const event of events) {
    const ms = event.at.getTime();
    if (event.timezone && ms >= tzAt) {
      timezone = event.timezone;
      tzAt = ms;
    }
  }
  return {
    handles: { [handleForChannel(channel)]: address },
    consents: events.map((e) => ({ channel: e.channel, action: e.action, at: e.at, source: e.source })),
    timezone,
  };
}

export function createConsentStore(options: { persistence: ConsentPersistence; now?: () => Date }): ConsentStore {
  const persistence = options?.persistence;
  if (!persistence || typeof persistence.append !== 'function' || typeof persistence.load !== 'function') {
    throw new TypeError('consent: persistence required');
  }
  const now = options.now ?? (() => new Date());
  return {
    async record(input) {
      await persistence.append(toConsentWrite(input, now));
    },
    async loadContact(companyId, channel, rawAddress) {
      requireCompany(companyId);
      if (!isChannel(channel)) return null;
      const address = normaliseAddress(channel, rawAddress);
      if (address === null) return null;
      const events = await persistence.load(companyId, channel, address);
      return contactFromEvents(channel, address, events);
    },
  };
}

/** Process-local persistence for tests and local runs. Lost on restart. */
export function createInMemoryConsentPersistence(): ConsentPersistence & { size(): number } {
  const rows: ConsentWrite[] = [];
  return {
    async append(event) {
      rows.push({ ...event });
    },
    async load(companyId, channel, address) {
      return rows
        .filter((r) => r.companyId === companyId && r.address === address && (r.channel === channel || r.channel === 'all'))
        .map((r) => ({ channel: r.channel, action: r.action, source: r.source, timezone: r.timezone, at: r.at }));
    },
    size: () => rows.length,
  };
}

export function createInMemoryConsentStore(now?: () => Date): ConsentStore {
  return createConsentStore({ persistence: createInMemoryConsentPersistence(), now });
}
