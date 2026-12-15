/**
 * The production binding for availability.read (#489): each call builds the booking service over the client of its
 * own withTenant transaction on the restricted desk_app role, so the answer is the booking API's own free slots (#630)
 * and row-level security pins the company. Reads only. A nested transaction is refused rather than opened, because
 * it would end the tenant transaction early.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { withTenant, type TenantPool } from '../../infrastructure/database/tenant-context.ts';
import { createBookingService } from '../../modules/chatbot/bookings/booking-service.ts';
import { createDrizzleBookingStorage } from '../../modules/chatbot/bookings/drizzle-booking-storage.ts';
import type { AvailabilityBinding, AvailabilityService } from './canonical-availability-read.ts';

type StorageDb = Parameters<typeof createDrizzleBookingStorage>[0]['db'];
type DrizzleClient = Parameters<typeof drizzle>[0];

export function createTenantAvailabilityBinding(options: { pool: TenantPool; appRole?: string; now?: () => Date }): AvailabilityBinding {
  const appRole = options.appRole ?? 'desk_app';
  return {
    run: (companyId, work) =>
      withTenant(
        options.pool,
        companyId,
        (client) => {
          const base = drizzle(client as unknown as DrizzleClient);
          const db = Object.assign(Object.create(base) as object, {
            transaction: () => Promise.reject(new Error('availability reads open no nested transaction')),
          }) as unknown as StorageDb;
          // The bookings flag gates booking pages and writes. This only reads the booking tables the migrations own.
          const service: AvailabilityService = createBookingService({
            storage: createDrizzleBookingStorage({ db, now: options.now }),
            now: options.now,
            enabled: true,
          });
          return work(service);
        },
        { appRole },
      ),
  };
}
