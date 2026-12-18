/**
 * Email delivery for customer_messages.send (#489). Owner decision, 18 December 2026: an owner or manager approves
 * each team draft to a customer, then Titan Zero emails it. The tool registry already requires that approval for
 * every customer_send tool (runtime/always-approval.ts); this module only runs after it.
 *
 * What a send does, in order:
 *   1. Reads the customer's email address from the company's own clients row. The address never comes from the tool
 *      input, so a draft cannot be pointed at another address.
 *   2. Runs the shared pre-send gate (suppression, consent, quiet hours), as booking reminders do.
 *   3. Sends plain text through the injected email sender.
 *
 * Every refusal throws CustomerEmailError with a fixed code. No code, message or result carries the address, so the
 * audit and the run never hold it. The result says sent, the channel and the provider's message id only.
 */
import type { CompanyId } from '../../services/ai-runtime/types.ts';
import type { SqlExecutor } from '../runtime/pg-store.ts';
import type { PreSendGate } from '../../modules/comms/presend-gate.ts';
import { runAdapterPreSendGate } from '../../modules/comms/adapter-presend-gate.ts';

/** Subject used when the draft gives none. */
export const CUSTOMER_EMAIL_DEFAULT_SUBJECT = 'A message about your service';

export type CustomerEmailFailure =
  | 'database_unavailable'
  | 'client_not_found'
  | 'client_has_no_email'
  | 'send_blocked'
  | 'send_failed';

export class CustomerEmailError extends Error {
  readonly code: CustomerEmailFailure;
  /** For send_blocked: the pre-send gate's reason code. */
  readonly detail: string | null;
  constructor(code: CustomerEmailFailure, detail: string | null = null) {
    super(detail === null ? `customer email not sent: ${code}` : `customer email not sent: ${code} (${detail})`);
    this.name = 'CustomerEmailError';
    this.code = code;
    this.detail = detail;
  }
}

/** The email call needed. createEmailServiceSender() in comms/email-provider-adapter.ts returns this shape. */
export type CustomerEmailTransport = (message: {
  to: string;
  subject: string;
  text: string;
  headers: Record<string, string>;
}) => Promise<{ success: boolean; error?: string; messageId?: string }>;

export interface CustomerEmailOptions {
  send: CustomerEmailTransport;
  /** The shared pre-send gate. Required: an email to a customer never skips it. */
  gate: PreSendGate;
}

export interface CustomerEmailInput {
  clientId: string;
  body: string;
  subject?: string;
}

export interface CustomerEmailResult {
  status: 'sent';
  sent: true;
  channel: 'email';
  messageId: string | null;
}

export type CustomerEmailSend = (
  companyId: CompanyId,
  input: CustomerEmailInput,
  db: SqlExecutor | undefined,
  actorId: string,
) => Promise<CustomerEmailResult>;

const SIMPLE_ADDRESS = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

export function createCustomerEmailSend(options: CustomerEmailOptions): CustomerEmailSend {
  if (!options || typeof options.send !== 'function') throw new TypeError('customer email needs a send function');
  if (!options.gate || typeof options.gate.check !== 'function' || typeof options.gate.recordBlock !== 'function') {
    throw new TypeError('customer email needs the shared pre-send gate');
  }
  return async (companyId, input, db, actorId) => {
    if (!db) throw new CustomerEmailError('database_unavailable');
    const found = await db.query('SELECT email FROM clients WHERE company_id = $1 AND id = $2', [companyId, input.clientId]);
    if (found.rows.length !== 1) throw new CustomerEmailError('client_not_found');
    const raw = found.rows[0]?.email;
    const address = typeof raw === 'string' ? raw.trim() : '';
    if (address === '' || address.length > 254 || !SIMPLE_ADDRESS.test(address)) throw new CustomerEmailError('client_has_no_email');

    const gated = await runAdapterPreSendGate(
      { gate: options.gate, gateSurface: 'reminder' },
      { companyId, channel: 'email', address, actorId },
    );
    if (gated.ok === false) throw new CustomerEmailError('send_blocked', gated.reason);

    const subject = typeof input.subject === 'string' && input.subject.trim() !== '' ? input.subject.trim() : CUSTOMER_EMAIL_DEFAULT_SUBJECT;
    let result: Awaited<ReturnType<CustomerEmailTransport>>;
    try {
      result = await options.send({ to: address, subject, text: input.body, headers: { 'X-Titan-Source': 'agent-team' } });
    } catch {
      throw new CustomerEmailError('send_failed');
    }
    if (!result || result.success !== true) throw new CustomerEmailError('send_failed');
    return {
      status: 'sent',
      sent: true,
      channel: 'email',
      messageId: typeof result.messageId === 'string' && result.messageId !== '' ? result.messageId : null,
    };
  };
}
