import { z } from "zod";
import { isValidIsoDate, isoDateStringSchema } from "./calendar-schemas.js";
import { diffNights, parseIsoDate } from "./format.js";
import { MAX_SEARCH_GUESTS, MAX_STAY_NIGHTS } from "./search-schemas.js";

export const BOOKING_STATUSES = [
  "pending",
  "confirmed",
  "declined",
  "cancelled_by_guest",
  "cancelled_by_host",
  "expired",
  "completed",
] as const;

export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BOOKING_STATUS_GROUPS = [
  "pending",
  "upcoming",
  "completed",
  "cancelled",
] as const;

export type BookingStatusGroup = (typeof BOOKING_STATUS_GROUPS)[number];

const BOOKING_GROUP_STATUSES: Readonly<Record<BookingStatusGroup, readonly BookingStatus[]>> = {
  pending: ["pending"],
  upcoming: ["confirmed"],
  completed: ["completed"],
  cancelled: ["cancelled_by_guest", "cancelled_by_host", "declined", "expired"],
};

export function getStatusesForBookingGroup(
  group: BookingStatusGroup,
): readonly BookingStatus[] {
  return BOOKING_GROUP_STATUSES[group];
}

export const CANCEL_PENALTY_TYPES = ["free_cancel", "late_cancel"] as const;

export type CancelPenaltyType = (typeof CANCEL_PENALTY_TYPES)[number];

export const MAX_GUEST_NOTE_LENGTH = 500;
export const MAX_HOST_DECLINE_REASON_LENGTH = 500;
export const MAX_CANCEL_REASON_LENGTH = 500;
export const AUTO_DECLINE_OVERLAP_REASON =
  "Dates are no longer available because another booking was confirmed.";
export const PG_EXCLUSION_VIOLATION_CODE = "23P01";
export const BOOKING_EXPIRY_HOURS = 24;
export const BOOKING_EXPIRY_MS = BOOKING_EXPIRY_HOURS * 60 * 60 * 1_000;

// Reject NUL bytes early so PostgreSQL text columns never throw a 500 on malformed input.
const noNullByte = (value: string): boolean => !value.includes("\0");

function emptyStringToUndefined(value: unknown): unknown {
  if (typeof value === "string" && value.trim().length === 0) {
    return undefined;
  }
  return value;
}

export const bookingIdParamSchema = z.string().uuid("Invalid booking identifier.");

export const bookingStatusSchema = z.enum(BOOKING_STATUSES, {
  errorMap: () => ({
    message:
      "Booking status must be pending, confirmed, declined, cancelled_by_guest, cancelled_by_host, expired, or completed.",
  }),
});

export const bookingStatusGroupSchema = z.enum(BOOKING_STATUS_GROUPS, {
  errorMap: () => ({
    message:
      "Booking status group must be pending, upcoming, completed, or cancelled.",
  }),
});

export const cancelPenaltyTypeSchema = z.enum(CANCEL_PENALTY_TYPES, {
  errorMap: () => ({
    message: "Cancel penalty type must be free_cancel or late_cancel.",
  }),
});

// Check-in must start strictly after `now` (UTC midnight) so `expires_at` is always in the future.
export function isCheckInInFutureUtc(now: Date, checkIn: string): boolean {
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) {
    throw new RangeError("Current timestamp must be a valid Date.");
  }

  return parseIsoDate(checkIn).getTime() > nowMs;
}

// Pending bookings expire at the earlier of createdAt + 24h or check_in 00:00:00Z.
export function calculateBookingExpiresAt(createdAt: Date, checkIn: string): Date {
  const createdMs = createdAt.getTime();
  if (!Number.isFinite(createdMs)) {
    throw new RangeError("Booking creation timestamp must be a valid Date.");
  }

  const checkInMidnightMs = parseIsoDate(checkIn).getTime();
  const expiryMs = Math.min(createdMs + BOOKING_EXPIRY_MS, checkInMidnightMs);
  return new Date(expiryMs);
}

// Half-open [startA, endA) and [startB, endB) overlap iff startA < endB AND startB < endA.
// Adjacent stays such as [10, 12) and [12, 14) do not overlap.
export function rangesOverlapHalfOpen(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
): boolean {
  const aStart = parseIsoDate(startA).getTime();
  const aEnd = parseIsoDate(endA).getTime();
  const bStart = parseIsoDate(startB).getTime();
  const bEnd = parseIsoDate(endB).getTime();
  if (aStart >= aEnd || bStart >= bEnd) {
    return false;
  }
  return aStart < bEnd && bStart < aEnd;
}

// A pending booking expires once UTC `now` reaches or passes `expiresAt`.
export function isBookingExpiredAt(expiresAt: Date, now: Date): boolean {
  const expiresMs = expiresAt.getTime();
  const nowMs = now.getTime();
  if (!Number.isFinite(expiresMs) || !Number.isFinite(nowMs)) {
    throw new RangeError("Expiration and current timestamps must be valid Dates.");
  }
  return nowMs >= expiresMs;
}

const guestNoteSchema = z
  .string({ invalid_type_error: "Guest note must be a string." })
  .trim()
  .max(
    MAX_GUEST_NOTE_LENGTH,
    `Guest note must be at most ${MAX_GUEST_NOTE_LENGTH} characters.`,
  )
  .refine(noNullByte, "Guest note contains invalid characters.")
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null);

export const createBookingRequestSchema = z
  .object({
    listing_id: z
      .string({ required_error: "Listing ID is required." })
      .uuid("Invalid listing identifier."),
    check_in: isoDateStringSchema,
    check_out: isoDateStringSchema,
    guests_count: z
      .number({
        required_error: "Guest count is required.",
        invalid_type_error: "Guest count must be a number.",
      })
      .int("Guest count must be a whole number.")
      .min(1, "Guest count must be at least 1.")
      .max(
        MAX_SEARCH_GUESTS,
        `Guest count must be at most ${MAX_SEARCH_GUESTS}.`,
      ),
    guest_note: guestNoteSchema,
  })
  .superRefine((data, ctx) => {
    if (!isValidIsoDate(data.check_in) || !isValidIsoDate(data.check_out)) {
      return;
    }

    const diffMs =
      parseIsoDate(data.check_out).getTime() - parseIsoDate(data.check_in).getTime();
    if (diffMs <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["check_out"],
        message: "Check-out date must be after check-in date.",
      });
      return;
    }

    const nights = diffNights(data.check_in, data.check_out);
    if (nights > MAX_STAY_NIGHTS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["check_out"],
        message: `Stay length cannot exceed ${MAX_STAY_NIGHTS} nights.`,
      });
    }
  });

export type CreateBookingRequestInput = z.infer<typeof createBookingRequestSchema>;

const bookingsFilterQuerySchema = z
  .object({
    status: z.preprocess(emptyStringToUndefined, bookingStatusSchema.optional()),
    group: z.preprocess(emptyStringToUndefined, bookingStatusGroupSchema.optional()),
  })
  .superRefine((data, ctx) => {
    if (data.status !== undefined && data.group !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["group"],
        message: "Cannot combine status and group filters.",
      });
    }
  });

export const guestTripsQuerySchema = bookingsFilterQuerySchema;

export type GuestTripsQueryInput = z.infer<typeof guestTripsQuerySchema>;

export const hostBookingsQuerySchema = bookingsFilterQuerySchema;

export type HostBookingsQueryInput = z.infer<typeof hostBookingsQuerySchema>;

const guestCancelReasonSchema = z
  .string({ invalid_type_error: "Cancellation reason must be a string." })
  .trim()
  .max(
    MAX_CANCEL_REASON_LENGTH,
    `Cancellation reason must be at most ${MAX_CANCEL_REASON_LENGTH} characters.`,
  )
  .refine(noNullByte, "Cancellation reason contains invalid characters.")
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null);

export const guestCancelBookingSchema = z.object({
  cancel_reason: guestCancelReasonSchema,
});

export type GuestCancelBookingInput = z.infer<typeof guestCancelBookingSchema>;

export const hostCancelBookingSchema = z.object({
  cancel_reason: z
    .string({
      required_error: "Cancellation reason is required.",
      invalid_type_error: "Cancellation reason must be a string.",
    })
    .trim()
    .min(1, "Cancellation reason is required.")
    .max(
      MAX_CANCEL_REASON_LENGTH,
      `Cancellation reason must be at most ${MAX_CANCEL_REASON_LENGTH} characters.`,
    )
    .refine(noNullByte, "Cancellation reason contains invalid characters."),
});

export type HostCancelBookingInput = z.infer<typeof hostCancelBookingSchema>;

const hostDeclineReasonSchema = z
  .string({ invalid_type_error: "Decline reason must be a string." })
  .trim()
  .max(
    MAX_HOST_DECLINE_REASON_LENGTH,
    `Decline reason must be at most ${MAX_HOST_DECLINE_REASON_LENGTH} characters.`,
  )
  .refine(noNullByte, "Decline reason contains invalid characters.")
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null);

export const declineHostBookingSchema = z.object({
  host_decline_reason: hostDeclineReasonSchema,
});

export type DeclineHostBookingInput = z.infer<typeof declineHostBookingSchema>;

export const runMaintenanceBodySchema = z.object({
  now: z
    .string({
      invalid_type_error: "Maintenance timestamp must be an ISO 8601 UTC datetime string.",
    })
    .datetime({
      offset: true,
      message: "Maintenance timestamp must be a valid ISO 8601 datetime with timezone offset or Z.",
    })
    .refine(
      (value) => isValidIsoDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value)),
      "Maintenance timestamp must be a valid calendar date and time.",
    )
    .optional(),
  listing_id: z
    .string({
      invalid_type_error: "Listing ID must be a UUID string.",
    })
    .uuid("Invalid listing identifier.")
    .optional(),
});

export type RunMaintenanceBodyInput = z.infer<typeof runMaintenanceBodySchema>;
