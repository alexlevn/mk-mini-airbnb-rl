import type { CancelPenaltyType } from "./booking-schemas.js";
import { formatUtcDate } from "./calendar-schemas.js";
import { parseIsoDate } from "./format.js";
import type { CancellationPolicy } from "./listing-schemas.js";

export const FLEXIBLE_FREE_CANCEL_HOURS = 24;
export const MODERATE_FREE_CANCEL_DAYS = 5;
export const STRICT_GRACE_AFTER_BOOKING_HOURS = 48;
export const STRICT_FREE_CANCEL_BEFORE_CHECKIN_DAYS = 14;

const MS_PER_HOUR = 60 * 60 * 1_000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const FLEXIBLE_FREE_CANCEL_MS = FLEXIBLE_FREE_CANCEL_HOURS * MS_PER_HOUR;
const MODERATE_FREE_CANCEL_MS = MODERATE_FREE_CANCEL_DAYS * MS_PER_DAY;
const STRICT_GRACE_MS = STRICT_GRACE_AFTER_BOOKING_HOURS * MS_PER_HOUR;
const STRICT_BEFORE_CHECKIN_MS = STRICT_FREE_CANCEL_BEFORE_CHECKIN_DAYS * MS_PER_DAY;

export type CancellableGuestBookingStatus = "pending" | "confirmed";

export interface EvaluateGuestCancellationInput {
  readonly status: CancellableGuestBookingStatus;
  readonly cancellationPolicy: CancellationPolicy;
  readonly checkIn: string;
  readonly createdAt: Date;
  readonly now: Date;
  readonly nightlyPriceSnapshotCents: number;
  readonly totalPriceCents: number;
}

export interface GuestCancellationEvaluation {
  readonly cancelPenaltyType: CancelPenaltyType;
  readonly cancelPenaltyCents: number;
  readonly freeCancelDeadline: Date | null;
  readonly evaluatedAt: Date;
}

function assertPositiveSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive safe integer.`);
  }
}

// Evaluates guest cancellation penalty strictly in UTC and integer USD cents.
export function evaluateGuestCancellation(
  input: EvaluateGuestCancellationInput,
): GuestCancellationEvaluation {
  const createdAtMs = input.createdAt.getTime();
  const nowMs = input.now.getTime();
  if (!Number.isFinite(createdAtMs) || !Number.isFinite(nowMs)) {
    throw new RangeError("Booking creation and evaluation timestamps must be valid Dates.");
  }

  assertPositiveSafeInteger(input.nightlyPriceSnapshotCents, "Nightly price snapshot cents");
  assertPositiveSafeInteger(input.totalPriceCents, "Total price cents");

  // Validate check_in date even for pending stays so malformed dates always fail deterministically.
  const checkInStartMs = parseIsoDate(input.checkIn).getTime();
  const evaluatedAt = new Date(nowMs);

  // Pending bookings have not been accepted by the host yet, so guests always cancel free (AC-P0-6.1).
  if (input.status === "pending") {
    return {
      cancelPenaltyType: "free_cancel",
      cancelPenaltyCents: 0,
      freeCancelDeadline: null,
      evaluatedAt,
    };
  }

  switch (input.cancellationPolicy) {
    case "flexible": {
      const deadlineMs = checkInStartMs - FLEXIBLE_FREE_CANCEL_MS;
      const isFree = checkInStartMs - nowMs >= FLEXIBLE_FREE_CANCEL_MS;
      return {
        cancelPenaltyType: isFree ? "free_cancel" : "late_cancel",
        cancelPenaltyCents: isFree ? 0 : input.nightlyPriceSnapshotCents,
        freeCancelDeadline: new Date(deadlineMs),
        evaluatedAt,
      };
    }

    case "moderate": {
      const deadlineMs = checkInStartMs - MODERATE_FREE_CANCEL_MS;
      const isFree = checkInStartMs - nowMs >= MODERATE_FREE_CANCEL_MS;
      // Integer half-up 50% of total stay cents (avoids floating-point drift).
      const latePenaltyCents = Math.floor((input.totalPriceCents + 1) / 2);
      return {
        cancelPenaltyType: isFree ? "free_cancel" : "late_cancel",
        cancelPenaltyCents: isFree ? 0 : latePenaltyCents,
        freeCancelDeadline: new Date(deadlineMs),
        evaluatedAt,
      };
    }

    case "strict": {
      const graceDeadlineMs = createdAtMs + STRICT_GRACE_MS;
      const checkInDeadlineMs = checkInStartMs - STRICT_BEFORE_CHECKIN_MS;
      // If booked after check_in - 14 days, no free-cancellation window ever existed.
      const freeCancelDeadline =
        createdAtMs <= checkInDeadlineMs
          ? new Date(Math.min(graceDeadlineMs, checkInDeadlineMs))
          : null;
      const isFree =
        nowMs - createdAtMs <= STRICT_GRACE_MS &&
        checkInStartMs - nowMs >= STRICT_BEFORE_CHECKIN_MS;
      return {
        cancelPenaltyType: isFree ? "free_cancel" : "late_cancel",
        cancelPenaltyCents: isFree ? 0 : input.totalPriceCents,
        freeCancelDeadline,
        evaluatedAt,
      };
    }
  }
}

// A confirmed stay completes strictly after its UTC check_out calendar date has passed (check_out < today UTC).
export function isBookingPastCheckoutUtc(checkOut: string, now: Date): boolean {
  // Validate checkOut as a real calendar YYYY-MM-DD before lexicographical ISO comparison.
  parseIsoDate(checkOut);
  const currentUtcDate = formatUtcDate(now);
  return checkOut < currentUtcDate;
}
