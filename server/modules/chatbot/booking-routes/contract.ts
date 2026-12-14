/**
 * Structural contract for the booking HTTP layer. This folder does not import the bookings module
 * (server/modules/chatbot/bookings/), which another agent is writing. The router depends only on
 * BookingService below. BookingStorage describes what that service is expected to sit on, and the
 * in-memory fakes in tests implement it.
 *
 * Every method takes companyId as its first argument and must read or write only rows carrying it.
 * Returning null for a row that exists under another company is required: the router maps null to 404,
 * so a cross-company id looks the same as a missing one.
 */

/**
 * Wire statuses. confirmed is the PHP migration default and the bookings slice's status (bookings/DECISIONS.md D5).
 * waitlisted is written by PHP BookingRuntime. cancelled is set only through the cancel route.
 */
export type BookingStatus = "confirmed" | "waitlisted" | "cancelled";

/** A booking as the HTTP layer returns it. No companyId: the caller already knows its own company. */
export interface BookingView {
  id: string;
  calendarId: number;
  startsAt: string;
  endsAt: string;
  status: BookingStatus;
  metadata: Record<string, unknown>;
  cancelReason: string | null;
  /** Who cancelled it, once cancelled (#630). */
  cancelledBy: "customer" | "owner" | "system" | null;
  /** Starts at 1 and goes up by one on every change. Send it back as expectedVersion to refuse stale edits. */
  version: number;
  /** The staff member the booking is with, or null (#630). */
  staffUserId: string | null;
  /** Price set on the server from the service catalogue, in cents, or null when no service was named (#630). */
  priceCents: number | null;
  currency: string | null;
  /** The catalogue service that priced the booking and its version at that time, or null (#630, migration 0053). */
  serviceId: string | null;
  serviceVersion: number | null;
  createdAt: string;
  updatedAt: string;
}

/** Row as storage holds it, carrying the company that owns it. */
export interface BookingRecord extends BookingView {
  companyId: string;
}

export interface BookingListQuery {
  calendarId?: number;
  status?: BookingStatus | "all";
  /** Inclusive lower bound on endsAt (ISO 8601 with offset). */
  from?: string;
  /** Exclusive upper bound on startsAt (ISO 8601 with offset). */
  to?: string;
  limit: number;
  offset: number;
}

export interface NewBookingInput {
  calendarId: number;
  startsAt: string;
  endsAt: string;
  /** Only confirmed or waitlisted can be set on create. Cancelling goes through cancelBooking. */
  status: "confirmed" | "waitlisted";
  metadata: Record<string, unknown>;
  /** business_services.id (#630). Optional. */
  serviceId?: string;
  /** users.id of the staff member (#630). Optional. */
  staffUserId?: string;
}

export interface BookingUpdateInput {
  startsAt?: string;
  endsAt?: string;
  status?: "confirmed" | "waitlisted";
  metadata?: Record<string, unknown>;
}

/** Weekday names as the calendars use them: "sunday" to "saturday". Times are "HH:MM", 24-hour. */
export type WeeklyHoursView = Partial<
  Record<"sunday" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday", { enabled: boolean; start: string; end: string }>
>;

/** One staff member's own weekly hours (#630). With these stored, bookings with them must fit both these and the calendar's. */
export interface StaffHoursView {
  staffUserId: string;
  timezone: string;
  availability: WeeklyHoursView;
  /** Send back as expectedVersion to refuse a stale edit. */
  version: number;
  updatedAt: string;
}

export interface StaffHoursInput {
  timezone: string;
  availability: WeeklyHoursView;
}

/** Leave, a day off or other blocked time for one staff member (#630). */
export interface TimeOffView {
  id: string;
  staffUserId: string;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  createdAt: string;
}

export interface TimeOffInput {
  startsAt: string;
  endsAt: string;
  reason?: string;
}

export interface AssistantSettingsView {
  /** The token itself is never returned. Only whether one is stored. */
  calendlyAccessTokenSet: boolean;
  bookingAssistantConditions: string[];
}

export interface AssistantSettingsUpdate {
  /** A string stores the token. null clears it. Undefined leaves it unchanged. */
  calendlyAccessToken?: string | null;
  bookingAssistantConditions?: string[];
}

export interface BookingStorage {
  listBookings(companyId: string, query: BookingListQuery): Promise<BookingRecord[]>;
  getBooking(companyId: string, id: string): Promise<BookingRecord | null>;
  insertBooking(
    companyId: string,
    row: NewBookingInput & { id: string; createdAt: string; updatedAt: string },
  ): Promise<BookingRecord>;
  updateBooking(
    companyId: string,
    id: string,
    patch: Partial<Omit<BookingRecord, "id" | "companyId" | "createdAt">>,
  ): Promise<BookingRecord | null>;
  /** Non-cancelled bookings on one calendar that overlap [startsAt, endsAt). */
  findOverlapping(
    companyId: string,
    calendarId: number,
    startsAt: string,
    endsAt: string,
    excludeId?: string,
  ): Promise<BookingRecord[]>;
  getAssistantSettings(companyId: string): Promise<{ calendlyAccessToken: string | null; bookingAssistantConditions: string[] } | null>;
  saveAssistantSettings(
    companyId: string,
    patch: { calendlyAccessToken?: string | null; bookingAssistantConditions?: string[] },
  ): Promise<void>;
}

/**
 * Business operations the routes call. Returns null when the booking does not exist for this company.
 * Throws an error with a numeric `status` (400 to 499) and a message for rule failures, such as an
 * overlap (409). The router duck-types on that shape, so the bookings module's own error class works
 * without being imported here.
 */
/**
 * Repeat-request and stale-edit options for a write (#630). idempotencyKey comes from the Idempotency-Key header;
 * actor names who sent it (such as "user:<id>"); expectedVersion is the version the caller last read.
 */
export interface BookingWriteContext {
  idempotencyKey?: string;
  actor?: string;
  expectedVersion?: number;
}

export interface BookingService {
  listBookings(companyId: string, query: BookingListQuery): Promise<BookingView[]>;
  getBooking(companyId: string, id: string): Promise<BookingView | null>;
  createBooking(companyId: string, input: NewBookingInput, write?: BookingWriteContext): Promise<BookingView>;
  updateBooking(
    companyId: string,
    id: string,
    patch: BookingUpdateInput,
    write?: BookingWriteContext,
  ): Promise<BookingView | null>;
  cancelBooking(
    companyId: string,
    id: string,
    reason: string | null,
    write?: BookingWriteContext,
  ): Promise<BookingView | null>;
  getAssistantSettings(companyId: string): Promise<AssistantSettingsView>;
  updateAssistantSettings(companyId: string, patch: AssistantSettingsUpdate): Promise<AssistantSettingsView>;

  /** Null when the staff member has no hours of their own (the calendar's hours apply) (#630). */
  getStaffHours(companyId: string, staffUserId: string): Promise<StaffHoursView | null>;
  /** 409 when expectedVersion no longer matches. 422 when the user is not active staff of the company. */
  setStaffHours(companyId: string, staffUserId: string, input: StaffHoursInput, expectedVersion?: number): Promise<StaffHoursView>;
  /** False when no hours were stored. */
  clearStaffHours(companyId: string, staffUserId: string): Promise<boolean>;
  listTimeOff(companyId: string, staffUserId: string, range: { from: string; to: string }): Promise<TimeOffView[]>;
  /** Bookings already confirmed in that time stay; their ids come back so the owner can move them. */
  addTimeOff(
    companyId: string,
    staffUserId: string,
    input: TimeOffInput,
  ): Promise<{ timeOff: TimeOffView; overlappingBookingIds: string[] }>;
  /** False when no such time off belongs to this staff member in the company. */
  removeTimeOff(companyId: string, staffUserId: string, id: string): Promise<boolean>;
}

export interface BookingRouteDef {
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
}

/** Mounted paths relative to the mount base (for example /api/chatbot). Kept next to the router. */
export const BOOKING_ROUTES: readonly BookingRouteDef[] = [
  { method: "GET", path: "/bookings" },
  { method: "POST", path: "/bookings" },
  { method: "GET", path: "/bookings/:id" },
  { method: "PATCH", path: "/bookings/:id" },
  { method: "POST", path: "/bookings/:id/cancel" },
  { method: "GET", path: "/booking-settings" },
  { method: "PATCH", path: "/booking-settings" },
  { method: "GET", path: "/staff/:userId/hours" },
  { method: "PUT", path: "/staff/:userId/hours" },
  { method: "DELETE", path: "/staff/:userId/hours" },
  { method: "GET", path: "/staff/:userId/time-off" },
  { method: "POST", path: "/staff/:userId/time-off" },
  { method: "DELETE", path: "/staff/:userId/time-off/:id" },
];
