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

export const CANCEL_PENALTY_TYPES = ["free_cancel", "late_cancel"] as const;

export type CancelPenaltyType = (typeof CANCEL_PENALTY_TYPES)[number];

export const MAX_GUEST_NOTE_LENGTH = 500;
export const BOOKING_EXPIRY_HOURS = 24;
export const BOOKING_EXPIRY_MS = BOOKING_EXPIRY_HOURS * 60 * 60 * 1_000;

// Reject NUL bytes early so PostgreSQL text columns never throw a 500 on malformed input.
const noNullByte = (value: string): boolean => !value.includes("\0");

export const bookingIdParamSchema = z.string().uuid("Invalid booking identifier.");

export const bookingStatusSchema = z.enum(BOOKING_STATUSES, {
  errorMap: () => ({
    message:
      "Booking status must be pending, confirmed, declined, cancelled_by_guest, cancelled_by_host, expired, or completed.",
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
