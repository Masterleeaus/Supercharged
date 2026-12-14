/**
 * Front Desk booking transport v1: create-only envelope validation.
 * This module is deliberately not an HTTP route or an authorization grant.
 * The caller must resolve the active site binding from storage, then lock/recheck
 * that binding and atomically consume the nonce with the canonical booking write.
 * A retry uses a fresh transport nonce and the same durable idempotency key.
 */
import {
 MAX_AI_REQUEST_BYTES, SIGNATURE_WINDOW_S, SITE_PATTERN, SITE_SECRET_PATTERN,
 lowerHeaders, verifyRequestSignature,
} from './contract.ts';
import { IDEMPOTENCY_KEY_PATTERN } from '../../modules/chatbot/bookings/idempotency.ts';

export const BOOKING_CONTRACT = 'tzfd-booking/1';
export const BOOKING_AUDIENCE = 'supercharged.booking.create';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELDS = ['calendar_id', 'service_id', 'customer_name', 'customer_email', 'customer_phone', 'starts_at', 'ends_at'] as const;
const REQUIRED = ['calendar_id', 'service_id', 'customer_name', 'starts_at', 'ends_at'] as const;
type Fields = Record<string, unknown>;
type BookingInput = Pick<Record<string, string>, typeof REQUIRED[number]> & {
 customer_email?: string; customer_phone?: string;
};
type Result =
 | {ok: false; status: 400 | 401; error: 'bad_request' | 'unauthorised'}
 | {ok: true; site: string; nonce: string; nonceExpiresAt: Date; idempotencyKey: string; booking: BookingInput};

const bad = () => ({ok: false, status: 400, error: 'bad_request'} as const);
const denied = () => ({ok: false, status: 401, error: 'unauthorised'} as const);
const object = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Use only a server-resolved binding; never populate it with request-supplied company or secret values.
 * The canonical booking engine still owns all date, catalogue, contact and availability validation.
 */
export function decodeSignedBookingCreate(
 raw: Buffer, headers: Record<string, unknown>, binding: {site: string; secret: string}, nowSeconds: number,
): Result {
 if (!Number.isSafeInteger(nowSeconds) || nowSeconds < 0 ||
     !SITE_PATTERN.test(binding.site) || !SITE_SECRET_PATTERN.test(binding.secret)) return denied();
 if (!Buffer.isBuffer(raw) || raw.length === 0 || raw.length > MAX_AI_REQUEST_BYTES) return bad();
 const body = raw.toString('utf8');
 if (!Buffer.from(body, 'utf8').equals(raw)) return bad();
 const h = lowerHeaders(headers);
 if (h['x-tzfd-site'] !== binding.site || h['x-tzfd-contract'] !== BOOKING_CONTRACT) return denied();
 const check = verifyRequestSignature(binding.secret, h, body, nowSeconds);
 if (!check.ok) return denied();
 let req: unknown;
 try { req = JSON.parse(body); } catch { return bad(); }
 if (!object(req) || Object.keys(req).length !== 5 ||
     req.contract !== BOOKING_CONTRACT || req.audience !== BOOKING_AUDIENCE || req.site !== binding.site ||
     typeof req.idempotency_key !== 'string' || !IDEMPOTENCY_KEY_PATTERN.test(req.idempotency_key) ||
     !object(req.booking)) return bad();
 const booking = req.booking;
 if (Object.keys(booking).some(k => !(FIELDS as readonly string[]).includes(k)) ||
     REQUIRED.some(k => typeof booking[k] !== 'string' || !(booking[k] as string).trim()) ||
     Object.values(booking).some(v => typeof v !== 'string') ||
     !UUID.test(booking.calendar_id as string) || !UUID.test(booking.service_id as string) ||
     ![booking.customer_email, booking.customer_phone].some(v => typeof v === 'string' && v.trim())) return bad();
 // Keep the nonce through the last accepted instant, plus the existing cleanup margin.
 const nonceExpiresAt = new Date((nowSeconds + 2 * SIGNATURE_WINDOW_S + 60) * 1000);
 return {ok: true, site: binding.site, nonce: check.nonce, nonceExpiresAt,
  idempotencyKey: req.idempotency_key, booking: booking as BookingInput};
}
