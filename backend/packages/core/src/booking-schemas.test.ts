import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  AUTO_DECLINE_OVERLAP_REASON,
  BOOKING_EXPIRY_HOURS,
  BOOKING_EXPIRY_MS,
  BOOKING_STATUSES,
  BOOKING_STATUS_GROUPS,
  CANCEL_PENALTY_TYPES,
  DEFAULT_FROM_EMAIL,
  MAX_CANCEL_REASON_LENGTH,
  MAX_GUEST_NOTE_LENGTH,
  MAX_HOST_DECLINE_REASON_LENGTH,
  PG_EXCLUSION_VIOLATION_CODE,
  bookingIdParamSchema,
  bookingStatusGroupSchema,
  buildBookingCancelledEmail,
  buildBookingCompletedEmail,
  buildBookingConfirmedEmail,
  buildBookingDeclinedEmail,
  buildBookingExpiredEmail,
  buildBookingRequestEmail,
  calculateBookingExpiresAt,
  createBookingRequestSchema,
  declineHostBookingSchema,
  getStatusesForBookingGroup,
  guestCancelBookingSchema,
  guestTripsQuerySchema,
  hostBookingsQuerySchema,
  hostCancelBookingSchema,
  isBookingExpiredAt,
  isCheckInInFutureUtc,
  rangesOverlapHalfOpen,
  runMaintenanceBodySchema,
} from "./index.js";

const VALID_LISTING_ID = "11111111-1111-4111-8111-111111111111";

describe("booking-schemas constants and UTC helpers", () => {
  it("exports expected booking enums and expiry bounds", () => {
    expect(BOOKING_STATUSES).toEqual([
      "pending",
      "confirmed",
      "declined",
      "cancelled_by_guest",
      "cancelled_by_host",
      "expired",
      "completed",
    ]);
    expect(CANCEL_PENALTY_TYPES).toEqual(["free_cancel", "late_cancel"]);
    expect(BOOKING_STATUS_GROUPS).toEqual(["pending", "upcoming", "completed", "cancelled"]);
    expect(MAX_GUEST_NOTE_LENGTH).toBe(500);
    expect(MAX_HOST_DECLINE_REASON_LENGTH).toBe(500);
    expect(MAX_CANCEL_REASON_LENGTH).toBe(500);
    expect(getStatusesForBookingGroup("pending")).toEqual(["pending"]);
    expect(getStatusesForBookingGroup("upcoming")).toEqual(["confirmed"]);
    expect(getStatusesForBookingGroup("completed")).toEqual(["completed"]);
    expect(getStatusesForBookingGroup("cancelled")).toEqual([
      "cancelled_by_guest",
      "cancelled_by_host",
      "declined",
      "expired",
    ]);
    expect(bookingStatusGroupSchema.safeParse("upcoming").success).toBe(true);
    expect(bookingStatusGroupSchema.safeParse("unknown").success).toBe(false);
    expect(AUTO_DECLINE_OVERLAP_REASON).toBe(
      "Dates are no longer available because another booking was confirmed.",
    );
    expect(PG_EXCLUSION_VIOLATION_CODE).toBe("23P01");
    expect(BOOKING_EXPIRY_HOURS).toBe(24);
    expect(BOOKING_EXPIRY_MS).toBe(86_400_000);
  });

  it("evaluates half-open date interval overlap correctly", () => {
    // Adjacent checkout/check-in ranges [10, 12) and [12, 14) do NOT overlap.
    expect(
      rangesOverlapHalfOpen("2027-06-10", "2027-06-12", "2027-06-12", "2027-06-14"),
    ).toBe(false);
    expect(
      rangesOverlapHalfOpen("2027-06-12", "2027-06-14", "2027-06-10", "2027-06-12"),
    ).toBe(false);

    // Overlapping [10, 12) and [11, 13) share night Jun 11.
    expect(
      rangesOverlapHalfOpen("2027-06-10", "2027-06-12", "2027-06-11", "2027-06-13"),
    ).toBe(true);
    expect(
      rangesOverlapHalfOpen("2027-06-10", "2027-06-15", "2027-06-11", "2027-06-12"),
    ).toBe(true);
    expect(
      rangesOverlapHalfOpen("2027-06-10", "2027-06-12", "2027-06-10", "2027-06-12"),
    ).toBe(true);

    // Disjoint or empty intervals do not overlap.
    expect(
      rangesOverlapHalfOpen("2027-06-10", "2027-06-12", "2027-06-14", "2027-06-16"),
    ).toBe(false);
    expect(
      rangesOverlapHalfOpen("2027-06-10", "2027-06-10", "2027-06-10", "2027-06-12"),
    ).toBe(false);
  });

  it("checks whether a booking is expired at a UTC instant", () => {
    const expiresAt = new Date("2027-06-06T12:00:00.000Z");
    expect(isBookingExpiredAt(expiresAt, new Date("2027-06-06T11:59:59.999Z"))).toBe(false);
    expect(isBookingExpiredAt(expiresAt, new Date("2027-06-06T12:00:00.000Z"))).toBe(true);
    expect(isBookingExpiredAt(expiresAt, new Date("2027-06-06T12:00:00.001Z"))).toBe(true);

    expect(() => isBookingExpiredAt(new Date(Number.NaN), expiresAt)).toThrow(RangeError);
    expect(() => isBookingExpiredAt(expiresAt, new Date(Number.NaN))).toThrow(RangeError);
  });

  it("checks whether check_in UTC midnight is strictly after now", () => {
    const beforeCheckIn = new Date("2027-06-09T23:59:59.999Z");
    const exactCheckInMidnight = new Date("2027-06-10T00:00:00.000Z");
    const afterCheckIn = new Date("2027-06-10T00:00:01.000Z");

    expect(isCheckInInFutureUtc(beforeCheckIn, "2027-06-10")).toBe(true);
    expect(isCheckInInFutureUtc(exactCheckInMidnight, "2027-06-10")).toBe(false);
    expect(isCheckInInFutureUtc(afterCheckIn, "2027-06-10")).toBe(false);

    expect(() => isCheckInInFutureUtc(new Date(Number.NaN), "2027-06-10")).toThrow(
      RangeError,
    );
    expect(() => isCheckInInFutureUtc(beforeCheckIn, "2027-02-29")).toThrow(RangeError);
  });

  it("calculates expires_at as min(created_at + 24h, check_in 00:00:00Z)", () => {
    // More than 24h before check_in -> created_at + 24h
    const wellBefore = new Date("2027-06-05T14:30:00.000Z");
    expect(calculateBookingExpiresAt(wellBefore, "2027-06-10").toISOString()).toBe(
      "2027-06-06T14:30:00.000Z",
    );

    // Less than 24h before check_in -> capped at check_in 00:00:00Z
    const shortlyBefore = new Date("2027-06-09T18:15:00.000Z");
    expect(calculateBookingExpiresAt(shortlyBefore, "2027-06-10").toISOString()).toBe(
      "2027-06-10T00:00:00.000Z",
    );

    // Exactly 24h before check_in -> both bounds coincide
    const exact24h = new Date("2027-06-09T00:00:00.000Z");
    expect(calculateBookingExpiresAt(exact24h, "2027-06-10").toISOString()).toBe(
      "2027-06-10T00:00:00.000Z",
    );

    expect(() =>
      calculateBookingExpiresAt(new Date(Number.NaN), "2027-06-10"),
    ).toThrow(RangeError);
  });
});

describe("createBookingRequestSchema", () => {
  it("accepts a valid request and trims guest_note", () => {
    const parsed = createBookingRequestSchema.parse({
      listing_id: VALID_LISTING_ID,
      check_in: "2027-06-10",
      check_out: "2027-06-13",
      guests_count: 2,
      guest_note: "  Arriving around 4 PM  ",
    });

    expect(parsed).toEqual({
      listing_id: VALID_LISTING_ID,
      check_in: "2027-06-10",
      check_out: "2027-06-13",
      guests_count: 2,
      guest_note: "Arriving around 4 PM",
    });
  });

  it("normalizes omitted, null, empty, and whitespace-only guest_note to null", () => {
    for (const rawNote of [undefined, null, "", "   \t\n  "]) {
      const parsed = createBookingRequestSchema.parse({
        listing_id: VALID_LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-11",
        guests_count: 1,
        ...(rawNote !== undefined ? { guest_note: rawNote } : {}),
      });
      expect(parsed.guest_note).toBeNull();
    }
  });

  it("accepts boundary 365-night stay and 500-character guest_note", () => {
    const note500 = "a".repeat(MAX_GUEST_NOTE_LENGTH);
    const parsed = createBookingRequestSchema.parse({
      listing_id: VALID_LISTING_ID,
      check_in: "2027-01-01",
      check_out: "2028-01-01",
      guests_count: 50,
      guest_note: note500,
    });

    expect(parsed.guests_count).toBe(50);
    expect(parsed.guest_note).toHaveLength(500);
  });

  it("rejects guest_note exceeding 500 chars or containing NUL byte", () => {
    const tooLong = createBookingRequestSchema.safeParse({
      listing_id: VALID_LISTING_ID,
      check_in: "2027-06-10",
      check_out: "2027-06-12",
      guests_count: 2,
      guest_note: "x".repeat(MAX_GUEST_NOTE_LENGTH + 1),
    });
    expect(tooLong.success).toBe(false);

    const withNul = createBookingRequestSchema.safeParse({
      listing_id: VALID_LISTING_ID,
      check_in: "2027-06-10",
      check_out: "2027-06-12",
      guests_count: 2,
      guest_note: "Hello\0Host",
    });
    expect(withNul.success).toBe(false);
  });

  it("rejects check_out <= check_in, stays over 365 nights, invalid dates, and bad UUIDs", () => {
    const sameDay = createBookingRequestSchema.safeParse({
      listing_id: VALID_LISTING_ID,
      check_in: "2027-06-10",
      check_out: "2027-06-10",
      guests_count: 2,
    });
    expect(sameDay.success).toBe(false);

    const reversed = createBookingRequestSchema.safeParse({
      listing_id: VALID_LISTING_ID,
      check_in: "2027-06-12",
      check_out: "2027-06-10",
      guests_count: 2,
    });
    expect(reversed.success).toBe(false);

    const overMaxNights = createBookingRequestSchema.safeParse({
      listing_id: VALID_LISTING_ID,
      check_in: "2027-01-01",
      check_out: "2028-01-02",
      guests_count: 2,
    });
    expect(overMaxNights.success).toBe(false);

    const invalidDate = createBookingRequestSchema.safeParse({
      listing_id: VALID_LISTING_ID,
      check_in: "2027-02-29",
      check_out: "2027-03-02",
      guests_count: 2,
    });
    expect(invalidDate.success).toBe(false);

    const badUuid = createBookingRequestSchema.safeParse({
      listing_id: "not-a-uuid",
      check_in: "2027-06-10",
      check_out: "2027-06-12",
      guests_count: 2,
    });
    expect(badUuid.success).toBe(false);
    expect(bookingIdParamSchema.safeParse("not-a-uuid").success).toBe(false);
    expect(bookingIdParamSchema.safeParse(VALID_LISTING_ID).success).toBe(true);
  });

  it("rejects guests_count 0, 51, decimals, and strings", () => {
    for (const invalidGuests of [0, -1, 51, 2.5, "2"]) {
      const result = createBookingRequestSchema.safeParse({
        listing_id: VALID_LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-12",
        guests_count: invalidGuests,
      });
      expect(result.success).toBe(false);
    }
  });
});

describe("buildBookingRequestEmail", () => {
  it("formats USD cents, UTC dates, expiration timestamp, and escapes HTML safely", () => {
    const message = buildBookingRequestEmail({
      to: "host@example.com",
      hostName: "Alex <Host>",
      guestName: 'Taylor "Guest" & Co',
      listingTitle: "Sunny Loft <script>alert(1)</script>\r\nInjected",
      bookingId: "22222222-2222-4222-8222-222222222222",
      checkIn: "2027-06-10",
      checkOut: "2027-06-13",
      nights: 3,
      guestsCount: 2,
      totalPriceCents: 48_550,
      guestNote: "<img src=x onerror=alert('xss')> & early arrival",
      expiresAt: new Date("2027-06-06T00:05:00.000Z"),
      webBaseUrl: "http://localhost:3514/",
    });

    expect(message.from).toBe(DEFAULT_FROM_EMAIL);
    expect(message.to).toBe("host@example.com");
    expect(message.subject).not.toContain("\r");
    expect(message.subject).not.toContain("\n");
    expect(message.subject).toContain("Sunny Loft");

    expect(message.text).toContain("Jun 10, 2027 - Jun 13, 2027 (3 nights)");
    expect(message.text).toContain("$485.50");
    expect(message.text).toContain("Jun 6, 2027, 00:05 UTC");
    expect(message.text).toContain("22222222-2222-4222-8222-222222222222");
    expect(message.text).toContain("http://localhost:3514/host");

    expect(message.html).not.toContain("<script>");
    expect(message.html).not.toContain("<img");
    expect(message.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(message.html).toContain(
      "&lt;img src=x onerror=alert(&#39;xss&#39;)&gt; &amp; early arrival",
    );
    expect(message.html).toContain("Alex &lt;Host&gt;");
    expect(message.html).toContain("Taylor &quot;Guest&quot; &amp; Co");
    expect(message.html).toContain("$485.50");
    expect(message.html).toContain("Jun 10, 2027 - Jun 13, 2027 (3 nights)");
    expect(message.html).toContain("Jun 6, 2027, 00:05 UTC");
  });

  it("omits guest note block when guestNote is null or blank", () => {
    const message = buildBookingRequestEmail({
      to: "host@example.com",
      hostName: "Minh",
      guestName: "Linh",
      listingTitle: "Riverside Studio",
      bookingId: "33333333-3333-4333-8333-333333333333",
      checkIn: "2027-07-01",
      checkOut: "2027-07-02",
      nights: 1,
      guestsCount: 1,
      totalPriceCents: 12_000,
      guestNote: null,
      expiresAt: new Date("2027-06-25T12:00:00.000Z"),
      webBaseUrl: "http://localhost:3514",
    });

    expect(message.text).toContain("1 night");
    expect(message.text).toContain("1 guest");
    expect(message.text).toContain("$120");
    expect(message.text).not.toContain("Guest note:");
    expect(message.html).not.toContain("Guest note:");
  });
});

describe("host booking, cancellation & maintenance schemas", () => {
  it("validates guestTripsQuerySchema and hostBookingsQuerySchema status/group filters", () => {
    for (const schema of [guestTripsQuerySchema, hostBookingsQuerySchema]) {
      expect(schema.parse({})).toEqual({ status: undefined, group: undefined });
      expect(schema.parse({ status: "", group: "   " })).toEqual({
        status: undefined,
        group: undefined,
      });
      expect(schema.parse({ status: "pending" })).toEqual({
        status: "pending",
        group: undefined,
      });
      expect(schema.parse({ status: "confirmed" })).toEqual({
        status: "confirmed",
        group: undefined,
      });
      expect(schema.parse({ group: "upcoming" })).toEqual({
        status: undefined,
        group: "upcoming",
      });
      expect(schema.parse({ group: "cancelled" })).toEqual({
        status: undefined,
        group: "cancelled",
      });
      expect(schema.safeParse({ status: "invalid_status" }).success).toBe(false);
      expect(schema.safeParse({ group: "invalid_group" }).success).toBe(false);

      // Combining both status and group must fail validation.
      const combined = schema.safeParse({ status: "pending", group: "pending" });
      expect(combined.success).toBe(false);
      if (!combined.success) {
        expect(combined.error.issues[0]?.message).toBe(
          "Cannot combine status and group filters.",
        );
      }
    }
  });

  it("validates and normalizes guestCancelBookingSchema", () => {
    expect(guestCancelBookingSchema.parse({})).toEqual({ cancel_reason: null });
    expect(guestCancelBookingSchema.parse({ cancel_reason: null })).toEqual({
      cancel_reason: null,
    });
    expect(guestCancelBookingSchema.parse({ cancel_reason: "   \t  " })).toEqual({
      cancel_reason: null,
    });
    expect(
      guestCancelBookingSchema.parse({ cancel_reason: "  Flight rescheduled  " }),
    ).toEqual({ cancel_reason: "Flight rescheduled" });
    expect(
      guestCancelBookingSchema.parse({
        cancel_reason: "a".repeat(MAX_CANCEL_REASON_LENGTH),
      }).cancel_reason,
    ).toHaveLength(MAX_CANCEL_REASON_LENGTH);

    expect(
      guestCancelBookingSchema.safeParse({
        cancel_reason: "a".repeat(MAX_CANCEL_REASON_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(
      guestCancelBookingSchema.safeParse({
        cancel_reason: "bad\0reason",
      }).success,
    ).toBe(false);
    expect(
      guestCancelBookingSchema.safeParse({ cancel_reason: 42 }).success,
    ).toBe(false);
  });

  it("validates hostCancelBookingSchema with mandatory non-blank cancel_reason", () => {
    expect(
      hostCancelBookingSchema.parse({ cancel_reason: "  Unexpected water leak  " }),
    ).toEqual({ cancel_reason: "Unexpected water leak" });
    expect(
      hostCancelBookingSchema.parse({
        cancel_reason: "b".repeat(MAX_CANCEL_REASON_LENGTH),
      }).cancel_reason,
    ).toHaveLength(MAX_CANCEL_REASON_LENGTH);

    for (const invalidPayload of [
      {},
      { cancel_reason: null },
      { cancel_reason: "" },
      { cancel_reason: "   \n\t  " },
      { cancel_reason: "b".repeat(MAX_CANCEL_REASON_LENGTH + 1) },
      { cancel_reason: "bad\0host" },
      { cancel_reason: 123 },
    ]) {
      const parsed = hostCancelBookingSchema.safeParse(invalidPayload);
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues[0]?.path).toEqual(["cancel_reason"]);
      }
    }
  });

  it("validates and normalizes declineHostBookingSchema", () => {
    expect(declineHostBookingSchema.parse({})).toEqual({ host_decline_reason: null });
    expect(declineHostBookingSchema.parse({ host_decline_reason: null })).toEqual({
      host_decline_reason: null,
    });
    expect(declineHostBookingSchema.parse({ host_decline_reason: "   " })).toEqual({
      host_decline_reason: null,
    });
    expect(
      declineHostBookingSchema.parse({ host_decline_reason: "  Maintenance window  " }),
    ).toEqual({ host_decline_reason: "Maintenance window" });
    expect(
      declineHostBookingSchema.parse({
        host_decline_reason: "a".repeat(MAX_HOST_DECLINE_REASON_LENGTH),
      }).host_decline_reason,
    ).toHaveLength(MAX_HOST_DECLINE_REASON_LENGTH);

    expect(
      declineHostBookingSchema.safeParse({
        host_decline_reason: "a".repeat(MAX_HOST_DECLINE_REASON_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(
      declineHostBookingSchema.safeParse({
        host_decline_reason: "bad\0reason",
      }).success,
    ).toBe(false);
    expect(
      declineHostBookingSchema.safeParse({ host_decline_reason: 123 }).success,
    ).toBe(false);
  });

  it("validates runMaintenanceBodySchema optional ISO 8601 UTC datetime and listing_id", () => {
    expect(runMaintenanceBodySchema.parse({})).toEqual({
      now: undefined,
      listing_id: undefined,
    });
    expect(
      runMaintenanceBodySchema.parse({ now: "2027-06-06T12:00:00.000Z" }),
    ).toEqual({ now: "2027-06-06T12:00:00.000Z", listing_id: undefined });
    expect(
      runMaintenanceBodySchema.parse({
        now: "2027-06-06T14:00:00+02:00",
        listing_id: VALID_LISTING_ID,
      }),
    ).toEqual({
      now: "2027-06-06T14:00:00+02:00",
      listing_id: VALID_LISTING_ID,
    });

    for (const invalid of [
      "2027-06-06",
      "2027-06-06T12:00:00",
      "2027-02-30T12:00:00Z",
      "not-a-timestamp",
      12345,
    ]) {
      expect(runMaintenanceBodySchema.safeParse({ now: invalid }).success).toBe(false);
    }

    expect(
      runMaintenanceBodySchema.safeParse({ listing_id: "not-a-uuid" }).success,
    ).toBe(false);
    expect(runMaintenanceBodySchema.safeParse({ listing_id: 123 }).success).toBe(false);
  });
});

describe("host decision & expiration email builders", () => {
  it("builds confirmed email with full address, check-in instructions, and HTML escaping", () => {
    const message = buildBookingConfirmedEmail({
      to: "guest@example.com",
      guestName: "Taylor <Guest>",
      hostName: 'Alex "Host" & Co',
      listingTitle: "Cliffside Villa\r\n<script>alert(1)</script>",
      bookingId: "44444444-4444-4444-8444-444444444444",
      checkIn: "2027-06-10",
      checkOut: "2027-06-13",
      nights: 3,
      guestsCount: 2,
      totalPriceCents: 61_000,
      fullAddress: "123 Ocean <View> Blvd, Apt #4",
      checkInInstructions: "Keybox code: <b>1234</b> & turn right",
      webBaseUrl: "http://localhost:3514/",
    });

    expect(message.from).toBe(DEFAULT_FROM_EMAIL);
    expect(message.to).toBe("guest@example.com");
    expect(message.subject).not.toContain("\r");
    expect(message.subject).not.toContain("\n");
    expect(message.subject).toContain("Booking confirmed:");

    expect(message.text).toContain("Jun 10, 2027 - Jun 13, 2027 (3 nights)");
    expect(message.text).toContain("$610");
    expect(message.text).toContain("123 Ocean <View> Blvd, Apt #4");
    expect(message.text).toContain("Keybox code: <b>1234</b> & turn right");
    expect(message.text).toContain(
      "http://localhost:3514/trips/44444444-4444-4444-8444-444444444444",
    );

    expect(message.html).not.toContain("<script>");
    expect(message.html).not.toContain("<b>1234</b>");
    expect(message.html).toContain("123 Ocean &lt;View&gt; Blvd, Apt #4");
    expect(message.html).toContain("Keybox code: &lt;b&gt;1234&lt;/b&gt; &amp; turn right");
    expect(message.html).toContain(
      "http://localhost:3514/trips/44444444-4444-4444-8444-444444444444",
    );
  });

  it("omits check-in instructions line in confirmed email when null or blank", () => {
    const message = buildBookingConfirmedEmail({
      to: "guest@example.com",
      guestName: "Linh",
      hostName: "Minh",
      listingTitle: "Garden Loft",
      bookingId: "55555555-5555-4555-8555-555555555555",
      checkIn: "2027-07-01",
      checkOut: "2027-07-02",
      nights: 1,
      guestsCount: 1,
      totalPriceCents: 9_500,
      fullAddress: "42 Garden Way",
      checkInInstructions: null,
      webBaseUrl: "http://localhost:3514",
    });

    expect(message.text).toContain("Full address: 42 Garden Way");
    expect(message.text).not.toContain("Check-in instructions:");
    expect(message.html).not.toContain("Check-in instructions:");
  });

  it("builds declined email with optional escaped reason and trip link", () => {
    const withReason = buildBookingDeclinedEmail({
      to: "guest@example.com",
      guestName: "Sam <Guest>",
      listingTitle: "Harbor Suite",
      bookingId: "66666666-6666-4666-8666-666666666666",
      checkIn: "2027-08-10",
      checkOut: "2027-08-12",
      nights: 2,
      declineReason: "<img src=x> Dates booked by another guest",
      webBaseUrl: "http://localhost:3514",
    });

    expect(withReason.subject).toBe("Booking request declined: Harbor Suite");
    expect(withReason.text).toContain("Aug 10, 2027 - Aug 12, 2027 (2 nights)");
    expect(withReason.text).toContain("Reason: <img src=x> Dates booked by another guest");
    expect(withReason.text).toContain(
      "http://localhost:3514/trips/66666666-6666-4666-8666-666666666666",
    );
    expect(withReason.html).not.toContain("<img");
    expect(withReason.html).toContain("&lt;img src=x&gt; Dates booked by another guest");

    const withoutReason = buildBookingDeclinedEmail({
      to: "guest@example.com",
      guestName: "Sam",
      listingTitle: "Harbor Suite",
      bookingId: "66666666-6666-4666-8666-666666666666",
      checkIn: "2027-08-10",
      checkOut: "2027-08-12",
      nights: 2,
      declineReason: null,
      webBaseUrl: "http://localhost:3514",
    });

    expect(withoutReason.text).not.toContain("Reason:");
    expect(withoutReason.html).not.toContain("Reason:");
  });

  it("builds expired email with UTC timestamp, trip link, and escaped title", () => {
    const message = buildBookingExpiredEmail({
      to: "guest@example.com",
      guestName: "Robin & Co",
      listingTitle: "Mountain <Cabin>",
      bookingId: "77777777-7777-4777-8777-777777777777",
      checkIn: "2027-09-01",
      checkOut: "2027-09-04",
      nights: 3,
      expiresAt: new Date("2027-08-25T15:30:00.000Z"),
      webBaseUrl: "http://localhost:3514",
    });

    expect(message.from).toBe(DEFAULT_FROM_EMAIL);
    expect(message.subject).toBe("Booking request expired: Mountain <Cabin>");
    expect(message.text).toContain("Sep 1, 2027 - Sep 4, 2027 (3 nights)");
    expect(message.text).toContain("Aug 25, 2027, 15:30 UTC");
    expect(message.text).toContain(
      "http://localhost:3514/trips/77777777-7777-4777-8777-777777777777",
    );
    expect(message.html).toContain("Mountain &lt;Cabin&gt;");
    expect(message.html).toContain("Robin &amp; Co");
    expect(message.html).toContain("Aug 25, 2027, 15:30 UTC");
  });

  it("builds guest-cancelled and host-cancelled emails with escaping, penalty info, and correct links", () => {
    const guestFreeCancel = buildBookingCancelledEmail({
      to: "host@example.com",
      recipientName: "Alex <Host>",
      actorName: 'Taylor "Guest" & Co',
      cancelledBy: "guest",
      listingTitle: "Sunny Loft\r\n<script>alert(1)</script>",
      bookingId: "88888888-8888-4888-8888-888888888888",
      checkIn: "2027-10-10",
      checkOut: "2027-10-13",
      nights: 3,
      cancelReason: "Change of <b>plans</b>",
      cancelPenaltyType: "free_cancel",
      cancelPenaltyCents: 0,
      webBaseUrl: "http://localhost:3514/",
    });

    expect(guestFreeCancel.from).toBe(DEFAULT_FROM_EMAIL);
    expect(guestFreeCancel.to).toBe("host@example.com");
    expect(guestFreeCancel.subject).not.toContain("\r");
    expect(guestFreeCancel.subject).not.toContain("\n");
    expect(guestFreeCancel.subject).toContain("Booking cancelled by guest:");
    expect(guestFreeCancel.text).toContain("Free cancellation ($0)");
    expect(guestFreeCancel.text).toContain("Cancellation reason: Change of <b>plans</b>");
    expect(guestFreeCancel.text).toContain("http://localhost:3514/host/bookings");
    expect(guestFreeCancel.html).not.toContain("<script>");
    expect(guestFreeCancel.html).toContain("Change of &lt;b&gt;plans&lt;/b&gt;");
    expect(guestFreeCancel.html).toContain("Free cancellation ($0)");

    const guestLateCancel = buildBookingCancelledEmail({
      to: "host@example.com",
      recipientName: "Alex",
      actorName: "Taylor",
      cancelledBy: "guest",
      listingTitle: "Sunny Loft",
      bookingId: "88888888-8888-4888-8888-888888888888",
      checkIn: "2027-10-10",
      checkOut: "2027-10-13",
      nights: 3,
      cancelReason: null,
      cancelPenaltyType: "late_cancel",
      cancelPenaltyCents: 17_550,
      webBaseUrl: "http://localhost:3514",
    });

    expect(guestLateCancel.text).toContain("Late cancellation ($175.50)");
    expect(guestLateCancel.text).not.toContain("Cancellation reason:");
    expect(guestLateCancel.html).not.toContain("Cancellation reason:");

    const hostCancel = buildBookingCancelledEmail({
      to: "guest@example.com",
      recipientName: "Taylor <Guest>",
      actorName: "Alex & Co",
      cancelledBy: "host",
      listingTitle: "Ocean View\nVilla",
      bookingId: "99999999-9999-4999-8999-999999999999",
      checkIn: "2027-11-01",
      checkOut: "2027-11-04",
      nights: 3,
      cancelReason: "Emergency <pipe> repair",
      cancelPenaltyType: null,
      cancelPenaltyCents: null,
      webBaseUrl: "http://localhost:3514",
    });

    expect(hostCancel.subject).toBe("Booking cancelled by host: Ocean View Villa");
    expect(hostCancel.text).toContain("Cancellation reason: Emergency <pipe> repair");
    expect(hostCancel.text).not.toContain("Cancellation policy result:");
    expect(hostCancel.text).toContain(
      "http://localhost:3514/trips/99999999-9999-4999-8999-999999999999",
    );
    expect(hostCancel.html).toContain("Emergency &lt;pipe&gt; repair");
    expect(hostCancel.html).toContain(
      "http://localhost:3514/trips/99999999-9999-4999-8999-999999999999",
    );
  });

  it("builds stay-completed email with dates, trip link, and HTML escaping", () => {
    const message = buildBookingCompletedEmail({
      to: "guest@example.com",
      guestName: "Sam <Guest> & Co",
      listingTitle: "Forest <Retreat>\r\nSuite",
      bookingId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      checkIn: "2027-12-01",
      checkOut: "2027-12-05",
      nights: 4,
      webBaseUrl: "http://localhost:3514/",
    });

    expect(message.from).toBe(DEFAULT_FROM_EMAIL);
    expect(message.to).toBe("guest@example.com");
    expect(message.subject).toBe("Stay completed: Forest <Retreat> Suite");
    expect(message.text).toContain("Dec 1, 2027 - Dec 5, 2027 (4 nights)");
    expect(message.text).toContain(
      "http://localhost:3514/trips/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    );
    expect(message.html).toContain("Forest &lt;Retreat&gt; Suite");
    expect(message.html).toContain("Sam &lt;Guest&gt; &amp; Co");
    expect(message.html).toContain(
      "http://localhost:3514/trips/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    );
  });
});

interface OpenApiOperation {
  operationId?: string;
  parameters?: Array<{ name?: string; in?: string }>;
  requestBody?: { required?: boolean };
  responses?: Record<string, unknown>;
}

interface OpenApiDocument {
  paths: Record<string, Record<string, OpenApiOperation>>;
  components: {
    schemas: Record<
      string,
      {
        enum?: unknown[];
        additionalProperties?: boolean;
        required?: string[];
        properties?: Record<string, { format?: string; type?: unknown }>;
      }
    >;
  };
}

describe("OpenAPI booking contract parity", () => {
  it("defines booking endpoints and strict privacy-safe schemas in contracts/openapi.yaml", () => {
    const specPath = path.resolve(
      import.meta.dirname,
      "../../../../contracts/openapi.yaml",
    );
    const spec = YAML.parse(fs.readFileSync(specPath, "utf8")) as OpenApiDocument;

    const createOp = spec.paths["/api/v1/bookings"]?.post;
    expect(createOp?.operationId).toBe("createBookingRequest");
    for (const status of ["201", "400", "401", "403", "404", "409"]) {
      expect(createOp?.responses).toHaveProperty(status);
    }

    const tripsOp = spec.paths["/api/v1/bookings/trips"]?.get;
    expect(tripsOp?.operationId).toBe("listGuestTrips");
    expect(tripsOp?.parameters?.map((param) => param.name)).toEqual(["status", "group"]);
    for (const status of ["200", "400", "401"]) {
      expect(tripsOp?.responses).toHaveProperty(status);
    }

    const detailOp = spec.paths["/api/v1/bookings/{bookingId}"]?.get;
    expect(detailOp?.operationId).toBe("getGuestBookingDetail");
    for (const status of ["200", "400", "401", "403", "404"]) {
      expect(detailOp?.responses).toHaveProperty(status);
    }

    const cancelPreviewOp = spec.paths["/api/v1/bookings/{bookingId}/cancel-preview"]?.get;
    expect(cancelPreviewOp?.operationId).toBe("previewGuestBookingCancellation");
    for (const status of ["200", "400", "401", "403", "404", "409"]) {
      expect(cancelPreviewOp?.responses).toHaveProperty(status);
    }

    const guestCancelOp = spec.paths["/api/v1/bookings/{bookingId}/cancel"]?.post;
    expect(guestCancelOp?.operationId).toBe("cancelGuestBooking");
    for (const status of ["200", "400", "401", "403", "404", "409"]) {
      expect(guestCancelOp?.responses).toHaveProperty(status);
    }

    const hostListOp = spec.paths["/api/v1/host/bookings"]?.get;
    expect(hostListOp?.operationId).toBe("listHostBookings");
    expect(hostListOp?.parameters?.map((param) => param.name)).toEqual([
      "status",
      "group",
    ]);
    for (const status of ["200", "400", "401"]) {
      expect(hostListOp?.responses).toHaveProperty(status);
    }

    const hostDetailOp = spec.paths["/api/v1/host/bookings/{bookingId}"]?.get;
    expect(hostDetailOp?.operationId).toBe("getHostBookingDetail");
    for (const status of ["200", "400", "401", "403", "404"]) {
      expect(hostDetailOp?.responses).toHaveProperty(status);
    }

    const hostConfirmOp = spec.paths["/api/v1/host/bookings/{bookingId}/confirm"]?.post;
    expect(hostConfirmOp?.operationId).toBe("confirmHostBooking");
    for (const status of ["200", "400", "401", "403", "404", "409"]) {
      expect(hostConfirmOp?.responses).toHaveProperty(status);
    }

    const hostDeclineOp = spec.paths["/api/v1/host/bookings/{bookingId}/decline"]?.post;
    expect(hostDeclineOp?.operationId).toBe("declineHostBooking");
    for (const status of ["200", "400", "401", "403", "404", "409"]) {
      expect(hostDeclineOp?.responses).toHaveProperty(status);
    }

    const hostCancelOp = spec.paths["/api/v1/host/bookings/{bookingId}/cancel"]?.post;
    expect(hostCancelOp?.operationId).toBe("cancelHostBooking");
    expect(hostCancelOp?.requestBody?.required).toBe(true);
    for (const status of ["200", "400", "401", "403", "404", "409"]) {
      expect(hostCancelOp?.responses).toHaveProperty(status);
    }

    const maintenanceOp = spec.paths["/api/v1/internal/run-maintenance"]?.post;
    expect(maintenanceOp?.operationId).toBe("runInternalMaintenance");
    for (const status of ["200", "400", "404"]) {
      expect(maintenanceOp?.responses).toHaveProperty(status);
    }

    expect(spec.components.schemas.BookingStatus?.enum).toEqual([...BOOKING_STATUSES]);
    expect(spec.components.schemas.BookingStatusGroup?.enum).toEqual([
      ...BOOKING_STATUS_GROUPS,
    ]);
    expect(spec.components.schemas.CancelPenaltyType?.enum).toEqual([
      ...CANCEL_PENALTY_TYPES,
    ]);

    const objectSchemas = [
      "CreateBookingRequest",
      "BookingListingSummary",
      "GuestBookingSummary",
      "GuestBookingDetail",
      "BookingRequestResponse",
      "GuestTripsResponse",
      "CancelBookingPreview",
      "CancelBookingPreviewResponse",
      "GuestCancelBookingRequest",
      "HostCancelBookingRequest",
      "BookingGuestSummary",
      "HostBookingDetail",
      "HostBookingsResponse",
      "HostBookingResponse",
      "ConfirmHostBookingResponse",
      "DeclineHostBookingRequest",
      "RunMaintenanceRequest",
      "RunMaintenanceResponse",
    ] as const;
    for (const schemaName of objectSchemas) {
      expect(
        spec.components.schemas[schemaName]?.additionalProperties,
        `${schemaName} must forbid additionalProperties`,
      ).toBe(false);
    }

    const listingSummaryKeys = Object.keys(
      spec.components.schemas.BookingListingSummary?.properties ?? {},
    );
    expect(listingSummaryKeys).toEqual([
      "id",
      "title",
      "property_type",
      "city",
      "neighborhood",
      "cover_photo_url",
    ]);
    expect(listingSummaryKeys).not.toContain("full_address");
    expect(listingSummaryKeys).not.toContain("check_in_instructions");

    const guestSummaryKeys = Object.keys(
      spec.components.schemas.BookingGuestSummary?.properties ?? {},
    );
    expect(guestSummaryKeys).toEqual(["id", "full_name", "avatar_url"]);
    expect(guestSummaryKeys).not.toContain("email");
    expect(guestSummaryKeys).not.toContain("phone");

    const summarySchema = spec.components.schemas.GuestBookingSummary;
    expect(summarySchema?.required).toHaveLength(17);
    expect(summarySchema?.required).toContain("has_review");
    expect(summarySchema?.properties?.total_price_cents?.format).toBe("int64");

    const detailSchema = spec.components.schemas.GuestBookingDetail;
    expect(detailSchema?.required).toHaveLength(26);
    expect(detailSchema?.required).toContain("has_review");
    expect(detailSchema?.required).toContain("review");
    expect(detailSchema?.required).not.toContain("full_address");
    expect(detailSchema?.required).not.toContain("check_in_instructions");
    expect(detailSchema?.properties).toHaveProperty("full_address");
    expect(detailSchema?.properties).toHaveProperty("check_in_instructions");
    expect(detailSchema?.properties?.total_price_cents?.format).toBe("int64");
    expect(detailSchema?.properties?.cancel_penalty_cents?.format).toBe("int64");

    const publicListingDetail = spec.components.schemas.PublicListingDetail;
    expect(publicListingDetail?.required).toHaveLength(25);
    expect(publicListingDetail?.required).toContain("is_favorited");
    expect(publicListingDetail?.required).not.toContain("full_address");
    expect(publicListingDetail?.required).not.toContain("check_in_instructions");
    expect(publicListingDetail?.properties).toHaveProperty("full_address");
    expect(publicListingDetail?.properties).toHaveProperty("check_in_instructions");

    const hostDetailSchema = spec.components.schemas.HostBookingDetail;
    expect(hostDetailSchema?.required).toHaveLength(24);
    expect(hostDetailSchema?.properties?.total_price_cents?.format).toBe("int64");
    expect(hostDetailSchema?.properties?.cancel_penalty_cents?.format).toBe("int64");

    const confirmRespSchema = spec.components.schemas.ConfirmHostBookingResponse;
    expect(confirmRespSchema?.required).toEqual(["booking", "auto_declined_count"]);

    const maintRespSchema = spec.components.schemas.RunMaintenanceResponse;
    expect(maintRespSchema?.required).toEqual([
      "expired_count",
      "completed_count",
      "ran_at",
    ]);

    const maintReqSchema = spec.components.schemas.RunMaintenanceRequest;
    expect(maintReqSchema?.properties).toHaveProperty("now");
    expect(maintReqSchema?.properties).toHaveProperty("listing_id");

    const cancelPreviewSchema = spec.components.schemas.CancelBookingPreview;
    expect(cancelPreviewSchema?.required).toEqual([
      "booking_id",
      "status",
      "cancellation_policy",
      "cancel_penalty_type",
      "cancel_penalty_cents",
      "total_price_cents",
      "nightly_price_snapshot_cents",
      "free_cancel_deadline",
      "evaluated_at",
    ]);
    expect(cancelPreviewSchema?.properties?.cancel_penalty_cents?.format).toBe("int64");
    expect(cancelPreviewSchema?.properties?.total_price_cents?.format).toBe("int64");

    expect(spec.components.schemas.CancelBookingPreviewResponse?.required).toEqual([
      "preview",
    ]);
    expect(spec.components.schemas.HostCancelBookingRequest?.required).toEqual([
      "cancel_reason",
    ]);
  });
});
