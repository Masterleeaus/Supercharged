/** Free hosted AI spending cap for the Front Desk (Scheduling & Enquiries Manager) plugin. Front Desk issue #542.
 *
 * Every hosted model call from a WordPress site goes through one meter (createFreeAiMeter). Before the call the
 * meter reserves the most the call could cost, in Australian dollars, against three monthly ledgers at once:
 * the site, the company and a global emergency ceiling. If any reservation would pass its cap, the call is refused
 * before the provider is contacted and the plugin answers locally. After the call the reservation is settled at the
 * cost the provider reported, or kept whole when the cost is uncertain (timeout, error after the call left, missing
 * usage). The reservation is a strict upper bound on what the provider can charge, so settled spend never passes a cap:
 *   - input tokens are counted as UTF-8 bytes of everything sent (a BPE token is at least one byte) plus the chat
 *     template overhead;
 *   - output tokens are capped by max_tokens on the request.
 *
 * Money is integer micro-AUD (1 AUD = 1,000,000). Prices are integer nano-USD per token (USD 0.15 per million
 * tokens = 150). Exchange rate is parts per million (1.60 AUD per USD = 1,600,000). All conversions round up.
 *
 * The monthly period is the calendar month in Australia/Melbourne. Pure module: no database, network or clock.
 * Stores: createMemoryFreeAiBudgetStore (below, tests) and createPostgresFreeAiBudgetStore (budget-store-pg.ts).
 */
import {randomUUID} from 'node:crypto';

export const AUD_MICRO = 1_000_000;
/** The absolute ceiling from issue #542: hosted model spend for one site never passes A$1.00 a month. */
export const SITE_HARD_CEILING_MICRO = 1_000_000;
/** Chat template overhead added to every chat request estimate (role markers and priming tokens). */
export const CHAT_OVERHEAD_TOKENS = 32;
export const PERIOD_TIME_ZONE = 'Australia/Melbourne';

export type PriceEntry = {provider: string; inputNanoUsd: number; outputNanoUsd: number};
export type PriceTable = {version: string; source: string; models: Record<string, PriceEntry>};

/** Standard (not batch) prices from OpenAI's published price list, read 2026-12-13. */
export const DEFAULT_PRICE_TABLE: PriceTable = Object.freeze({
 version: 'openai-2026-12-13',
 source: 'https://cdn.openai.com/API/docs/txt/llms-models-pricing.txt',
 models: Object.freeze({
  'gpt-4o-mini': Object.freeze({provider: 'openai', inputNanoUsd: 150, outputNanoUsd: 600}),
  'text-embedding-3-small': Object.freeze({provider: 'openai', inputNanoUsd: 20, outputNanoUsd: 0}),
 }),
}) as PriceTable;

export type FreeAiConfig = {
 enabled: boolean;
 siteCapMicro: number;
 companyCapMicro: number;
 globalCapMicro: number;
 siteRequestsPerMonth: number;
 fxPpm: number;
 prices: PriceTable;
 maxAttempts: number;
 staleReservationMs: number;
 warnings: string[];
};

const DEFAULTS = {
 siteCapAud: '0.30',
 companyCapAud: '1.00',
 globalCapAud: '25.00',
 siteRequestsPerMonth: 1500,
 usdAud: '1.60',
 maxAttempts: 1,
 staleReservationMs: 10 * 60 * 1000,
};

const MONEY = /^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,6})?$/;

/** '0.30' -> 300000. Returns null for anything that is not a plain non-negative decimal. */
export function parseMicro(value: string): number | null {
 const v = value.trim();
 if (!MONEY.test(v)) return null;
 const [whole, frac = ''] = v.split('.');
 return Number(whole) * AUD_MICRO + Number(frac.padEnd(6, '0'));
}

export function formatAud(micro: number): string {
 const sign = micro < 0 ? '-' : '';
 const abs = Math.abs(Math.trunc(micro));
 return `${sign}A$${Math.floor(abs / AUD_MICRO)}.${String(abs % AUD_MICRO).padStart(6, '0')}`;
}

function checkPriceTable(raw: unknown): PriceTable | null {
 if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
 const t = raw as Record<string, unknown>;
 if (typeof t.version !== 'string' || t.version === '' || t.version.length > 64) return null;
 if (!t.models || typeof t.models !== 'object' || Array.isArray(t.models)) return null;
 const models: Record<string, PriceEntry> = {};
 for (const [name, entry] of Object.entries(t.models as Record<string, unknown>)) {
  const e = entry as Record<string, unknown> | null;
  if (!/^[A-Za-z0-9._:-]{1,80}$/.test(name) || !e || typeof e !== 'object') return null;
  const ok = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000;
  if (typeof e.provider !== 'string' || !ok(e.inputNanoUsd) || !ok(e.outputNanoUsd)) return null;
  models[name] = {provider: e.provider, inputNanoUsd: e.inputNanoUsd as number, outputNanoUsd: e.outputNanoUsd as number};
 }
 return {version: t.version, source: typeof t.source === 'string' ? t.source : '', models};
}

/** Reads the Free AI settings. Never throws: bad values fall back to the safe default and are listed in warnings. */
export function readFreeAiConfig(env: Record<string, string | undefined> = process.env): FreeAiConfig {
 const warnings: string[] = [];
 const money = (name: string, fallback: string) => {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return parseMicro(fallback) as number;
  const v = parseMicro(raw);
  if (v === null) {
   warnings.push(`${name} is not a plain amount; using ${fallback}`);
   return parseMicro(fallback) as number;
  }
  return v;
 };
 const int = (name: string, fallback: number, min: number, max: number) => {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
   warnings.push(`${name} must be a whole number from ${min} to ${max}; using ${fallback}`);
   return fallback;
  }
  return n;
 };

 // Kill switch. Unset means on; anything other than 1/true/0/false turns Free AI off (fail closed).
 const enabledRaw = env.TZFD_FREE_AI_ENABLED?.trim() ?? '';
 const enabled = enabledRaw === '' || enabledRaw === '1' || enabledRaw === 'true';
 if (!['', '0', '1', 'true', 'false'].includes(enabledRaw)) warnings.push('TZFD_FREE_AI_ENABLED must be 1 or 0; Free AI is off');

 let siteCapMicro = money('TZFD_FREE_AI_SITE_CAP_AUD', DEFAULTS.siteCapAud);
 if (siteCapMicro > SITE_HARD_CEILING_MICRO) {
  warnings.push('TZFD_FREE_AI_SITE_CAP_AUD is above the A$1.00 hard ceiling; using A$1.00');
  siteCapMicro = SITE_HARD_CEILING_MICRO;
 }
 const companyCapMicro = money('TZFD_FREE_AI_COMPANY_CAP_AUD', DEFAULTS.companyCapAud);
 const globalCapMicro = money('TZFD_FREE_AI_GLOBAL_CAP_AUD', DEFAULTS.globalCapAud);

 let fxPpm = parseMicro(DEFAULTS.usdAud) as number;
 if (env.TZFD_AI_USD_AUD?.trim()) {
  const v = parseMicro(env.TZFD_AI_USD_AUD);
  if (v === null || v < 500_000 || v > 5_000_000) warnings.push(`TZFD_AI_USD_AUD must be between 0.5 and 5; using ${DEFAULTS.usdAud}`);
  else fxPpm = v;
 }

 let prices = DEFAULT_PRICE_TABLE;
 if (env.TZFD_AI_PRICES_JSON?.trim()) {
  let parsed: PriceTable | null = null;
  try {
   parsed = checkPriceTable(JSON.parse(env.TZFD_AI_PRICES_JSON));
  } catch {
   parsed = null;
  }
  if (parsed) prices = parsed;
  else warnings.push('TZFD_AI_PRICES_JSON is not a valid price table; using the built-in table');
 }

 return {
  enabled,
  siteCapMicro,
  companyCapMicro,
  globalCapMicro,
  siteRequestsPerMonth: int('TZFD_FREE_AI_SITE_REQUESTS', DEFAULTS.siteRequestsPerMonth, 0, 1_000_000),
  fxPpm,
  prices,
  maxAttempts: int('TZFD_AI_MAX_ATTEMPTS', DEFAULTS.maxAttempts, 1, 2),
  staleReservationMs: int('TZFD_AI_STALE_RESERVATION_MS', DEFAULTS.staleReservationMs, 60_000, 24 * 60 * 60 * 1000),
  warnings,
 };
}

/** Calendar month in Australia/Melbourne, as YYYY-MM. */
export function monthPeriod(nowMs: number, timeZone = PERIOD_TIME_ZONE): string {
 const parts = new Intl.DateTimeFormat('en-AU', {timeZone, year: 'numeric', month: '2-digit'}).formatToParts(new Date(nowMs));
 const year = parts.find((p) => p.type === 'year')?.value;
 const month = parts.find((p) => p.type === 'month')?.value;
 return `${year}-${month}`;
}

/** Cost in micro-AUD, rounded up. Uses BigInt so no step can lose precision. */
export function costMicro(price: PriceEntry, tokens: {input: number; output: number}, fxPpm: number): number {
 const nanoUsd = BigInt(tokens.input) * BigInt(price.inputNanoUsd) + BigInt(tokens.output) * BigInt(price.outputNanoUsd);
 const scaled = nanoUsd * BigInt(fxPpm);
 const divisor = 1_000_000_000n;
 const micro = scaled / divisor + (scaled % divisor === 0n ? 0n : 1n);
 return Number(micro);
}

/** Upper bound on the input tokens of a chat request: bytes of every message plus template overhead. */
export function chatInputBound(messages: string[]): number {
 return messages.reduce((n, m) => n + Buffer.byteLength(m, 'utf8'), 0) + CHAT_OVERHEAD_TOKENS;
}

/** Upper bound on the input tokens of an embedding request. */
export function embeddingInputBound(text: string): number {
 return Buffer.byteLength(text, 'utf8');
}

export type RefusalReason =
 | 'paused' | 'no_price' | 'site_cap' | 'company_cap' | 'global_cap' | 'site_requests' | 'duplicate' | 'connection_inactive';

export type Reservation = {
 receiptId: string;
 idempotencyKey: string;
 period: string;
 siteId: string;
 companyId: string;
 connectionId: string;
 feature: string;
 purpose: 'interactive' | 'background';
 provider: string;
 model: string;
 priceVersion: string;
 inputNanoUsd: number;
 outputNanoUsd: number;
 fxPpm: number;
 attempt: number;
 estimateMicro: number;
 estimateInputTokens: number;
 estimateOutputTokens: number;
};

export type Caps = {siteMicro: number; companyMicro: number; globalMicro: number; siteRequests: number};

export type Settlement = {
 status: 'settled' | 'settled_uncertain';
 actualMicro: number;
 tokensIn: number;
 tokensOut: number;
 embeddingTokens: number;
 usageReported: boolean;
 modelVersion: string | null;
 providerRequestId: string | null;
 outcome: string;
};

export type LedgerRow = {scope: 'site' | 'company' | 'global'; scopeId: string; companyId: string | null; reservedMicro: number; spentMicro: number; requests: number};

export interface FreeAiBudgetStore {
 /** Atomic: checks the connection is still active and bound, then reserves against site, company and global or refuses. */
 reserve(r: Reservation, caps: Caps): Promise<{ok: true} | {ok: false; reason: RefusalReason}>;
 /** Settles a reserved receipt once. False when it was not reserved (already settled, released or unknown). */
 settle(receiptId: string, s: Settlement): Promise<boolean>;
 /** Gives a reservation back when nothing was charged. False when it was not reserved. */
 release(receiptId: string, outcome: string): Promise<boolean>;
 /** Reservations older than the date, oldest first. */
 staleReservations(olderThan: Date, limit: number): Promise<{receiptId: string; estimateMicro: number}[]>;
 /** The kill switch stored in the database (true = paused). */
 isPaused(): Promise<boolean>;
 setPaused(paused: boolean, by: string): Promise<void>;
 ledger(period: string, companyId: string): Promise<LedgerRow[]>;
}

/** Thrown by a model when a call fails. billed says whether the provider may have charged for it. */
export class ModelCallError extends Error {
 billed: 'no' | 'unknown';
 retryable: boolean;
 constructor(message: string, billed: 'no' | 'unknown', retryable: boolean) {
  super(message);
  this.name = 'ModelCallError';
  this.billed = billed;
  this.retryable = retryable;
 }
}

export type ProviderUsage = {inputTokens?: number; outputTokens?: number; modelVersion?: string | null; requestId?: string | null} | null;

export type MeterRequest = {
 siteId: string;
 companyId: string;
 connectionId: string;
 feature: string;
 purpose?: 'interactive' | 'background';
 /** The signed request's nonce: with the attempt number it makes the receipt idempotent. */
 nonce: string;
 attempt: number;
 model: string;
 inputTokensBound: number;
 outputTokensBound: number;
};

export type MeterResult<T> =
 | {ok: true; value: T; chargedMicro: number; receiptId: string}
 | {ok: false; reason: RefusalReason}
 | {ok: false; reason: 'call_failed'; error: unknown; chargedMicro: number; retryable: boolean};

const safeCount = (n: unknown): number | null => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null);

export function createFreeAiMeter({store, config, clock = Date.now, newId = randomUUID, onWarning = () => undefined}: {
 store: FreeAiBudgetStore;
 config: FreeAiConfig;
 clock?: () => number;
 newId?: () => string;
 onWarning?: (message: string, detail?: Record<string, unknown>) => void;
}) {
 let lastSweep = 0;

 async function sweepStale(force = false): Promise<number> {
  const now = clock();
  if (!force && now - lastSweep < 60_000) return 0;
  lastSweep = now;
  const stale = await store.staleReservations(new Date(now - config.staleReservationMs), 100);
  let settled = 0;
  for (const s of stale) {
   const ok = await store.settle(s.receiptId, {
    status: 'settled_uncertain', actualMicro: s.estimateMicro, tokensIn: 0, tokensOut: 0, embeddingTokens: 0,
    usageReported: false, modelVersion: null, providerRequestId: null, outcome: 'stale_reservation',
   });
   if (ok) settled += 1;
  }
  return settled;
 }

 return {
  config,
  sweepStale,
  async run<T>(req: MeterRequest, call: () => Promise<{value: T; usage: ProviderUsage}>): Promise<MeterResult<T>> {
   if (!config.enabled) return {ok: false, reason: 'paused'};
   const price = config.prices.models[req.model];
   if (!price) return {ok: false, reason: 'no_price'};
   await sweepStale().catch((error) => onWarning('stale reservation sweep failed', {error: String(error)}));

   const estimateMicro = costMicro(price, {input: req.inputTokensBound, output: req.outputTokensBound}, config.fxPpm);
   const receiptId = newId();
   const reservation: Reservation = {
    receiptId,
    idempotencyKey: `${req.siteId}:${req.nonce}:${req.attempt}`,
    period: monthPeriod(clock()),
    siteId: req.siteId, companyId: req.companyId, connectionId: req.connectionId,
    feature: req.feature, purpose: req.purpose ?? 'interactive',
    provider: price.provider, model: req.model, priceVersion: config.prices.version,
    inputNanoUsd: price.inputNanoUsd, outputNanoUsd: price.outputNanoUsd, fxPpm: config.fxPpm,
    attempt: req.attempt, estimateMicro,
    estimateInputTokens: req.inputTokensBound, estimateOutputTokens: req.outputTokensBound,
   };
   const reserved = await store.reserve(reservation, {
    siteMicro: config.siteCapMicro, companyMicro: config.companyCapMicro, globalMicro: config.globalCapMicro,
    siteRequests: config.siteRequestsPerMonth,
   });
   if (reserved.ok === false) return {ok: false, reason: reserved.reason};

   let out: {value: T; usage: ProviderUsage};
   try {
    out = await call();
   } catch (error) {
    const billed = error instanceof ModelCallError ? error.billed : 'unknown';
    const retryable = error instanceof ModelCallError ? error.retryable : false;
    if (billed === 'no') {
     await store.release(receiptId, 'provider_refused');
     return {ok: false, reason: 'call_failed', error, chargedMicro: 0, retryable};
    }
    // The provider may have run the request: keep the whole reservation as the charge.
    await store.settle(receiptId, {
     status: 'settled_uncertain', actualMicro: estimateMicro, tokensIn: 0, tokensOut: 0, embeddingTokens: 0,
     usageReported: false, modelVersion: null, providerRequestId: null, outcome: 'call_failed',
    });
    return {ok: false, reason: 'call_failed', error, chargedMicro: estimateMicro, retryable};
   }

   const isEmbedding = price.outputNanoUsd === 0 && req.outputTokensBound === 0;
   const tokensIn = safeCount(out.usage?.inputTokens);
   const tokensOut = isEmbedding ? 0 : safeCount(out.usage?.outputTokens);
   const reported = tokensIn !== null && tokensOut !== null;
   let actualMicro = reported ? costMicro(price, {input: tokensIn, output: tokensOut}, config.fxPpm) : estimateMicro;
   let outcome = reported ? 'ok' : 'usage_missing';
   if (actualMicro > estimateMicro) {
    // Should not happen: the estimate is an upper bound. Record what the provider reported and say so.
    onWarning('provider usage above the reservation', {receiptId, estimateMicro, actualMicro});
    outcome = 'usage_above_reservation';
   }
   await store.settle(receiptId, {
    status: reported ? 'settled' : 'settled_uncertain',
    actualMicro,
    tokensIn: isEmbedding ? 0 : tokensIn ?? 0,
    tokensOut: tokensOut ?? 0,
    embeddingTokens: isEmbedding ? tokensIn ?? 0 : 0,
    usageReported: reported,
    modelVersion: typeof out.usage?.modelVersion === 'string' ? out.usage.modelVersion.slice(0, 80) : null,
    providerRequestId: typeof out.usage?.requestId === 'string' ? out.usage.requestId.slice(0, 120) : null,
    outcome,
   });
   actualMicro = Math.max(0, actualMicro);
   return {ok: true, value: out.value, chargedMicro: actualMicro, receiptId};
  },
 };
}

export type FreeAiMeter = ReturnType<typeof createFreeAiMeter>;

/** A promise mutex: the memory store runs one ledger change at a time, like the row locks in Postgres. */
function createMutex() {
 let tail: Promise<unknown> = Promise.resolve();
 return <T>(fn: () => Promise<T> | T): Promise<T> => {
  const run = tail.then(fn, fn);
  tail = run.catch(() => undefined);
  return run;
 };
}

type MemoryReceipt = Reservation & {status: 'reserved' | 'settled' | 'settled_uncertain' | 'released'; createdAtMs: number; settlement?: Settlement; releaseOutcome?: string};

/** Same contract as the Postgres store. isActive says whether a connection is still active for that site and company. */
export function createMemoryFreeAiBudgetStore({clock = Date.now, isActive = () => true}: {
 clock?: () => number;
 isActive?: (connectionId: string, siteId: string, companyId: string) => boolean | Promise<boolean>;
} = {}) {
 const exclusive = createMutex();
 const ledger = new Map<string, LedgerRow & {period: string}>();
 const receipts = new Map<string, MemoryReceipt>();
 const keys = new Set<string>();
 let paused = false;

 const row = (period: string, scope: LedgerRow['scope'], scopeId: string, companyId: string | null) => {
  const k = `${period}|${scope}|${scopeId}`;
  let r = ledger.get(k);
  if (!r) {
   r = {period, scope, scopeId, companyId, reservedMicro: 0, spentMicro: 0, requests: 0};
   ledger.set(k, r);
  }
  return r;
 };

 const rowsFor = (r: Reservation) => [
  row(r.period, 'site', r.siteId, r.companyId),
  row(r.period, 'company', r.companyId, r.companyId),
  row(r.period, 'global', '*', null),
 ];

 const store: FreeAiBudgetStore & {receipts: () => MemoryReceipt[]; rows: () => (LedgerRow & {period: string})[]} = {
  reserve: (r, caps) => exclusive(async () => {
   if (!(await isActive(r.connectionId, r.siteId, r.companyId))) return {ok: false, reason: 'connection_inactive'} as const;
   if (paused) return {ok: false, reason: 'paused'} as const;
   if (keys.has(r.idempotencyKey)) return {ok: false, reason: 'duplicate'} as const;
   const [site, company, global] = rowsFor(r);
   // A site row belongs to the company that first used it this month; moving the site does not reset its spend.
   if (site.companyId !== r.companyId) return {ok: false, reason: 'connection_inactive'} as const;
   if (site.requests >= caps.siteRequests) return {ok: false, reason: 'site_requests'} as const;
   if (site.reservedMicro + site.spentMicro + r.estimateMicro > caps.siteMicro) return {ok: false, reason: 'site_cap'} as const;
   if (company.reservedMicro + company.spentMicro + r.estimateMicro > caps.companyMicro) return {ok: false, reason: 'company_cap'} as const;
   if (global.reservedMicro + global.spentMicro + r.estimateMicro > caps.globalMicro) return {ok: false, reason: 'global_cap'} as const;
   for (const x of [site, company, global]) x.reservedMicro += r.estimateMicro;
   site.requests += 1;
   keys.add(r.idempotencyKey);
   receipts.set(r.receiptId, {...r, status: 'reserved', createdAtMs: clock()});
   return {ok: true} as const;
  }),
  settle: (id, s) => exclusive(async () => {
   const rec = receipts.get(id);
   if (!rec || rec.status !== 'reserved') return false;
   for (const x of rowsFor(rec)) {
    x.reservedMicro -= rec.estimateMicro;
    x.spentMicro += s.actualMicro;
   }
   rec.status = s.status;
   rec.settlement = s;
   return true;
  }),
  release: (id, outcome) => exclusive(async () => {
   const rec = receipts.get(id);
   if (!rec || rec.status !== 'reserved') return false;
   for (const x of rowsFor(rec)) x.reservedMicro -= rec.estimateMicro;
   rec.status = 'released';
   rec.releaseOutcome = outcome;
   return true;
  }),
  staleReservations: async (olderThan, limit) => [...receipts.values()]
   .filter((r) => r.status === 'reserved' && r.createdAtMs < olderThan.getTime())
   .sort((a, b) => a.createdAtMs - b.createdAtMs)
   .slice(0, limit)
   .map((r) => ({receiptId: r.receiptId, estimateMicro: r.estimateMicro})),
  isPaused: async () => paused,
  setPaused: async (p) => { paused = p; },
  ledger: async (period, companyId) => [...ledger.values()]
   .filter((r) => r.period === period && r.companyId === companyId)
   .map(({period: _p, ...rest}) => ({...rest})),
  receipts: () => [...receipts.values()].map((r) => ({...r})),
  rows: () => [...ledger.values()].map((r) => ({...r})),
 };
 return store;
}

export type CostInputs = {
 /** Measured bills for the period, in AUD, by cost line. Shared fixed costs of the Supercharged service. */
 infrastructureAud: Record<string, string>;
 /** Payment, FX and other per-site variable costs for the period, AUD. */
 variableAud?: Record<string, string>;
 /** Measured provider invoice for the period, AUD, when known. Compared with the metered model spend. */
 providerInvoiceAud?: string;
 /** How many active sites carry the shared costs. Measured, not assumed. */
 activeSites: number;
};

export type CostReport = {
 period: string;
 activeSites: number;
 modelSpendMicro: number;
 modelPerSiteMicro: number;
 infrastructureMicro: number;
 variableMicro: number;
 nonModelPerSiteMicro: number;
 allInPerSiteMicro: number;
 providerInvoiceMicro: number | null;
 targetMicro: number;
 ceilingMicro: number;
 meetsTarget: boolean;
 meetsCeiling: boolean;
 sensitivity: {activeSites: number; allInPerSiteMicro: number; meetsCeiling: boolean}[];
 method: string;
};

/** All-in cost per active Free site (issue #542, "all-in cost ceiling clarification"). Model spend and the rest are
 * shown apart. Shared fixed costs are divided by the measured number of active sites; the sensitivity rows show the
 * same costs spread over half, double and five times that number, so the effect of the assumption is visible. */
export function buildCostReport(period: string, modelSpendMicro: number, inputs: CostInputs): CostReport {
 const sum = (lines: Record<string, string> | undefined) => Object.entries(lines ?? {}).reduce((n, [name, v]) => {
  const m = parseMicro(String(v));
  if (m === null) throw new TypeError(`cost line ${name} is not a plain AUD amount`);
  return n + m;
 }, 0);
 if (!Number.isSafeInteger(inputs.activeSites) || inputs.activeSites < 1) throw new TypeError('activeSites must be a whole number of at least 1');
 const infrastructureMicro = sum(inputs.infrastructureAud);
 const variableMicro = sum(inputs.variableAud);
 const providerInvoiceMicro = inputs.providerInvoiceAud === undefined ? null : parseMicro(inputs.providerInvoiceAud);
 const perSite = (total: number, sites: number) => Math.ceil(total / sites);
 const targetMicro = 500_000;
 const ceilingMicro = SITE_HARD_CEILING_MICRO;
 const allIn = (sites: number) => perSite(modelSpendMicro, sites) + perSite(infrastructureMicro + variableMicro, sites);
 const allInPerSiteMicro = allIn(inputs.activeSites);
 const sensitivity = [0.5, 1, 2, 5].map((f) => Math.max(1, Math.round(inputs.activeSites * f))).map((sites) => {
  const v = allIn(sites);
  return {activeSites: sites, allInPerSiteMicro: v, meetsCeiling: v <= ceilingMicro};
 });
 return {
  period,
  activeSites: inputs.activeSites,
  modelSpendMicro,
  modelPerSiteMicro: perSite(modelSpendMicro, inputs.activeSites),
  infrastructureMicro,
  variableMicro,
  nonModelPerSiteMicro: perSite(infrastructureMicro + variableMicro, inputs.activeSites),
  allInPerSiteMicro,
  providerInvoiceMicro,
  targetMicro,
  ceilingMicro,
  meetsTarget: allInPerSiteMicro <= targetMicro,
  meetsCeiling: allInPerSiteMicro <= ceilingMicro,
  sensitivity,
  method: 'Measured shared costs divided evenly by measured active Free sites (a site with at least one hosted request in the month). Model spend is metered per request.',
 };
}
