import { describe, expect, it } from "vitest";
import {
  FLEXIBLE_FREE_CANCEL_HOURS,
  MODERATE_FREE_CANCEL_DAYS,
  STRICT_FREE_CANCEL_BEFORE_CHECKIN_DAYS,
  STRICT_GRACE_AFTER_BOOKING_HOURS,
  evaluateGuestCancellation,
  isBookingPastCheckoutUtc,
} from "./index.js";

describe("cancellation policy constants", () => {
  it("exports UTC cutoff constants matching the cancellation policy", () => {
    expect(FLEXIBLE_FREE_CANCEL_HOURS).toBe(24);
    expect(MODERATE_FREE_CANCEL_DAYS).toBe(5);
    expect(STRICT_GRACE_AFTER_BOOKING_HOURS).toBe(48);
    expect(STRICT_FREE_CANCEL_BEFORE_CHECKIN_DAYS).toBe(14);
  });
});

describe("evaluateGuestCancellation", () => {
  it("always returns free_cancel with 0 penalty and null deadline for pending bookings under all policies", () => {
    const nearCheckIn = new Date("2027-06-09T23:30:00.000Z");
    for (const cancellationPolicy of ["flexible", "moderate", "strict"] as const) {
      const result = evaluateGuestCancellation({
        status: "pending",
        cancellationPolicy,
        checkIn: "2027-06-10",
        createdAt: new Date("2027-06-09T20:00:00.000Z"),
        now: nearCheckIn,
        nightlyPriceSnapshotCents: 15_000,
        totalPriceCents: 48_000,
      });

      expect(result).toEqual({
        cancelPenaltyType: "free_cancel",
        cancelPenaltyCents: 0,
        freeCancelDeadline: null,
        evaluatedAt: nearCheckIn,
      });
    }
  });

  it("evaluates flexible policy at exact -24h boundary, +1ms after boundary, and after check-in", () => {
    const baseInput = {
      status: "confirmed" as const,
      cancellationPolicy: "flexible" as const,
      checkIn: "2027-06-10",
      createdAt: new Date("2027-06-01T10:00:00.000Z"),
      nightlyPriceSnapshotCents: 12_500,
      totalPriceCents: 40_000,
    };

    // Exactly 24h before 2027-06-10T00:00:00.000Z -> free_cancel.
    const exactBoundary = new Date("2027-06-09T00:00:00.000Z");
    const freeResult = evaluateGuestCancellation({
      ...baseInput,
      now: exactBoundary,
    });
    expect(freeResult.cancelPenaltyType).toBe("free_cancel");
    expect(freeResult.cancelPenaltyCents).toBe(0);
    expect(freeResult.freeCancelDeadline?.toISOString()).toBe("2027-06-09T00:00:00.000Z");
    expect(freeResult.evaluatedAt.toISOString()).toBe("2027-06-09T00:00:00.000Z");

    // 1ms past the 24h cutoff -> late_cancel charging 100% of first night.
    const oneMsLate = new Date("2027-06-09T00:00:00.001Z");
    const lateResult = evaluateGuestCancellation({
      ...baseInput,
      now: oneMsLate,
    });
    expect(lateResult.cancelPenaltyType).toBe("late_cancel");
    expect(lateResult.cancelPenaltyCents).toBe(12_500);
    expect(lateResult.freeCancelDeadline?.toISOString()).toBe("2027-06-09T00:00:00.000Z");

    // After check-in UTC midnight -> late_cancel charging 100% of first night.
    const afterCheckIn = new Date("2027-06-10T15:00:00.000Z");
    const afterResult = evaluateGuestCancellation({
      ...baseInput,
      now: afterCheckIn,
    });
    expect(afterResult.cancelPenaltyType).toBe("late_cancel");
    expect(afterResult.cancelPenaltyCents).toBe(12_500);
  });

  it("evaluates moderate policy at exact -5d boundary and +1ms with even and odd total cents", () => {
    const baseInput = {
      status: "confirmed" as const,
      cancellationPolicy: "moderate" as const,
      checkIn: "2027-06-10",
      createdAt: new Date("2027-05-20T10:00:00.000Z"),
      nightlyPriceSnapshotCents: 10_000,
    };

    // Exactly 5 days before 2027-06-10T00:00:00.000Z -> free_cancel.
    const exactBoundary = new Date("2027-06-05T00:00:00.000Z");
    const freeResult = evaluateGuestCancellation({
      ...baseInput,
      totalPriceCents: 35_000,
      now: exactBoundary,
    });
    expect(freeResult.cancelPenaltyType).toBe("free_cancel");
    expect(freeResult.cancelPenaltyCents).toBe(0);
    expect(freeResult.freeCancelDeadline?.toISOString()).toBe("2027-06-05T00:00:00.000Z");

    // 1ms past 5-day cutoff with even total -> exact 50% (35000 -> 17500).
    const oneMsLate = new Date("2027-06-05T00:00:00.001Z");
    const evenLate = evaluateGuestCancellation({
      ...baseInput,
      totalPriceCents: 35_000,
      now: oneMsLate,
    });
    expect(evenLate.cancelPenaltyType).toBe("late_cancel");
    expect(evenLate.cancelPenaltyCents).toBe(17_500);

    // 1ms past 5-day cutoff with odd total -> half-up integer cents (10001 -> 5001).
    const oddLate = evaluateGuestCancellation({
      ...baseInput,
      totalPriceCents: 10_001,
      now: oneMsLate,
    });
    expect(oddLate.cancelPenaltyType).toBe("late_cancel");
    expect(oddLate.cancelPenaltyCents).toBe(5_001);
  });

  it("evaluates strict policy across 48h grace window, 14-day cutoff, and late booking creation", () => {
    const baseInput = {
      status: "confirmed" as const,
      cancellationPolicy: "strict" as const,
      checkIn: "2027-06-20", // 14-day cutoff is 2027-06-06T00:00:00.000Z
      nightlyPriceSnapshotCents: 20_000,
      totalPriceCents: 65_000,
    };

    // Booked far ahead: 48h grace ends before 14-day cutoff -> deadline is createdAt + 48h.
    const earlyCreatedAt = new Date("2027-06-01T10:00:00.000Z");
    const exactGrace = evaluateGuestCancellation({
      ...baseInput,
      createdAt: earlyCreatedAt,
      now: new Date("2027-06-03T10:00:00.000Z"),
    });
    expect(exactGrace.cancelPenaltyType).toBe("free_cancel");
    expect(exactGrace.cancelPenaltyCents).toBe(0);
    expect(exactGrace.freeCancelDeadline?.toISOString()).toBe("2027-06-03T10:00:00.000Z");

    // 1ms past 48h grace even though > 14 days remain -> late_cancel (100% total).
    const pastGrace = evaluateGuestCancellation({
      ...baseInput,
      createdAt: earlyCreatedAt,
      now: new Date("2027-06-03T10:00:00.001Z"),
    });
    expect(pastGrace.cancelPenaltyType).toBe("late_cancel");
    expect(pastGrace.cancelPenaltyCents).toBe(65_000);
    expect(pastGrace.freeCancelDeadline?.toISOString()).toBe("2027-06-03T10:00:00.000Z");

    // Booked 14 days + 12 hours before check-in: 14-day cutoff comes before createdAt + 48h.
    const nearCutoffCreatedAt = new Date("2027-06-05T12:00:00.000Z");
    const exactFourteenDays = evaluateGuestCancellation({
      ...baseInput,
      createdAt: nearCutoffCreatedAt,
      now: new Date("2027-06-06T00:00:00.000Z"),
    });
    expect(exactFourteenDays.cancelPenaltyType).toBe("free_cancel");
    expect(exactFourteenDays.cancelPenaltyCents).toBe(0);
    expect(exactFourteenDays.freeCancelDeadline?.toISOString()).toBe(
      "2027-06-06T00:00:00.000Z",
    );

    // 1ms past 14-day cutoff even though booked only 12 hours ago -> late_cancel.
    const pastFourteenDays = evaluateGuestCancellation({
      ...baseInput,
      createdAt: nearCutoffCreatedAt,
      now: new Date("2027-06-06T00:00:00.001Z"),
    });
    expect(pastFourteenDays.cancelPenaltyType).toBe("late_cancel");
    expect(pastFourteenDays.cancelPenaltyCents).toBe(65_000);
    expect(pastFourteenDays.freeCancelDeadline?.toISOString()).toBe(
      "2027-06-06T00:00:00.000Z",
    );

    // Booked < 14 days before check-in -> always late_cancel and freeCancelDeadline is null.
    const bookedWithin14Days = new Date("2027-06-07T00:00:00.000Z");
    const immediateCancel = evaluateGuestCancellation({
      ...baseInput,
      createdAt: bookedWithin14Days,
      now: new Date("2027-06-07T01:00:00.000Z"),
    });
    expect(immediateCancel.cancelPenaltyType).toBe("late_cancel");
    expect(immediateCancel.cancelPenaltyCents).toBe(65_000);
    expect(immediateCancel.freeCancelDeadline).toBeNull();
  });

  it("throws RangeError on invalid dates or non-positive/non-integer cent inputs", () => {
    const valid = {
      status: "confirmed" as const,
      cancellationPolicy: "flexible" as const,
      checkIn: "2027-06-10",
      createdAt: new Date("2027-06-01T00:00:00.000Z"),
      now: new Date("2027-06-02T00:00:00.000Z"),
      nightlyPriceSnapshotCents: 10_000,
      totalPriceCents: 20_000,
    };

    expect(() =>
      evaluateGuestCancellation({ ...valid, createdAt: new Date(Number.NaN) }),
    ).toThrow(RangeError);
    expect(() =>
      evaluateGuestCancellation({ ...valid, now: new Date(Number.NaN) }),
    ).toThrow(RangeError);
    expect(() =>
      evaluateGuestCancellation({ ...valid, checkIn: "2027-02-29" }),
    ).toThrow(RangeError);
    expect(() =>
      evaluateGuestCancellation({ ...valid, nightlyPriceSnapshotCents: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      evaluateGuestCancellation({ ...valid, totalPriceCents: 12.5 }),
    ).toThrow(RangeError);
  });
});

describe("isBookingPastCheckoutUtc", () => {
  it("returns true strictly when check_out < current UTC calendar date", () => {
    // Day before check_out -> false.
    expect(
      isBookingPastCheckoutUtc("2027-06-13", new Date("2027-06-12T23:59:59.999Z")),
    ).toBe(false);

    // Last millisecond of check_out date in UTC -> still false.
    expect(
      isBookingPastCheckoutUtc("2027-06-13", new Date("2027-06-13T23:59:59.999Z")),
    ).toBe(false);

    // First millisecond of the day after check_out in UTC -> true.
    expect(
      isBookingPastCheckoutUtc("2027-06-13", new Date("2027-06-14T00:00:00.000Z")),
    ).toBe(true);

    expect(() =>
      isBookingPastCheckoutUtc("2027-02-29", new Date("2027-06-14T00:00:00.000Z")),
    ).toThrow(RangeError);
    expect(() =>
      isBookingPastCheckoutUtc("2027-06-13", new Date(Number.NaN)),
    ).toThrow(RangeError);
  });
});
