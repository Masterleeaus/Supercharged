// Production composition of the pre-send gate. Built by server/routes/core/verified-marketing-routes.ts
// for the inbox. Its limits are deliberate and fail closed:
//   - Suppression: the caller may pass a durable list (createDurableSuppressionList, warmed per company).
//     Without one, an in-memory list is used, which is lost on restart.
//   - Consent: the caller passes the consent store (consent-store.ts, table comms_consent_events, #553).
//     Without one, loadContact returns null and every send is refused as 'no_consent' (fail closed).
//   - Quiet hours come from the company settings store, read in the recipient's timezone by the gate.
//   - Each block is written to the comms audit log as comms.send_blocked, with its reason.
import { buildCommsAuditEvent } from './comms-audit-events.ts';
import { createCommsAuditSink, type AuditWriter } from './audit-sink.ts';
import { createPreSendGate, type BlockedSendRecord, type PreSendGate } from './presend-gate.ts';
import { createDurableSuppressionList, createSuppressionList, type SuppressionList } from './suppression.ts';
import { createConsentStore, type ConsentStore } from './consent-store.ts';
import { createPostgresConsentPersistence } from './consent-store-postgres.ts';
import { createPostgresSuppressionPersistence } from './suppression-postgres.ts';
import type { TenantPool, TenantQueryClient } from '../../infrastructure/database/tenant-context.ts';
import { createCompanySettingsStore, getDefaultCompanySettingsStore, type CompanySettingsStore } from '../settings/company-settings.ts';

export interface ProductionPreSendGateOptions {
  /** Durable audit writer, e.g. logAuditEvent from services/audit-log. Required. */
  write: AuditWriter;
  settings?: CompanySettingsStore;
  now?: () => Date;
  /** Durable contact consent (#553). Without it every send is refused as no_consent. */
  consent?: ConsentStore;
  /** Suppression list. Defaults to a process-local list. */
  suppression?: SuppressionList;
}

export function createProductionPreSendGate(options: ProductionPreSendGateOptions): PreSendGate {
  if (!options || typeof options.write !== 'function') throw new TypeError('pre-send gate: audit writer required');
  const sink = createCommsAuditSink({ write: options.write });
  const settings = options.settings ?? getDefaultCompanySettingsStore();
  const now = options.now ?? (() => new Date());

  return createPreSendGate({
    suppression: options.suppression ?? createSuppressionList(),
    // Null means no consent record, so the send is refused.
    async loadContact(companyId, channel, address) {
      return options.consent ? options.consent.loadContact(companyId, channel, address) : null;
    },
    async loadQuietHours(companyId) {
      const stored = await settings.getQuietHours(companyId);
      if (!stored.ok) throw new Error('quiet hours unavailable');
      return stored.settings
        ? { startHour: stored.settings.startHour, endHour: stored.settings.endHour }
        : null;
    },
    now,
    async recordBlocked(record: BlockedSendRecord) {
      const built = buildCommsAuditEvent('comms.send_blocked', {
        companyId: record.companyId,
        actorId: record.actorId,
        at: record.at,
        target: record.messageId
          ? { type: 'message', id: record.messageId }
          : { type: 'send', id: record.threadId ?? 'none' },
        detail: { channel: record.channel, surface: record.surface, reason: record.reason },
      });
      await sink.forCompanyDurable(built.companyId)({
        action: built.type,
        companyId: built.companyId,
        actorId: built.actorId,
        at: built.at,
        target: built.target,
        detail: built.detail,
      });
    },
  });
}

/**
 * The production gate over PostgreSQL (#553): durable suppression (comms_suppressions, migration 0027) and
 * durable consent (comms_consent_events, migration 0033). The company's suppression rows are loaded before
 * each check, so a STOP or bounce recorded by another process is honoured. A load failure blocks the send
 * as gate_error (fail closed).
 */
export function createPostgresPreSendGate(options: {
  pool: TenantPool;
  /** Internal composition only: share the caller's pinned tenant transaction. */
  run?: <T>(companyId: string, work: (client: TenantQueryClient) => Promise<T>) => Promise<T>;
  write: AuditWriter;
  settings?: CompanySettingsStore;
  now?: () => Date;
}): PreSendGate & { consent: ConsentStore } {
  if (!options || !options.pool) throw new TypeError('pre-send gate: pool required');
  const consent = createConsentStore({ persistence: createPostgresConsentPersistence({ pool: options.pool, run: options.run }), now: options.now });
  const suppression = createDurableSuppressionList({
    persistence: createPostgresSuppressionPersistence({ pool: options.pool, run: options.run }),
  });
  const gate = createProductionPreSendGate({
    write: options.write,
    settings: options.settings ?? createCompanySettingsStore({ pool: options.pool, run: options.run }),
    now: options.now,
    consent,
    suppression,
  });
  return {
    consent,
    async check(input) {
      try {
        await suppression.warm(input.companyId);
      } catch {
        return { allowed: false, reason: 'gate_error' };
      }
      return gate.check(input);
    },
    recordBlock: (input, reason, refs) => gate.recordBlock(input, reason, refs),
  };
}
