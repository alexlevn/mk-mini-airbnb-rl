import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  BOOKING_EXPIRY_HOURS,
  BOOKING_EXPIRY_MS,
  BOOKING_STATUSES,
  CANCEL_PENALTY_TYPES,
  DEFAULT_FROM_EMAIL,
  MAX_GUEST_NOTE_LENGTH,
  bookingIdParamSchema,
  buildBookingRequestEmail,
  calculateBookingExpiresAt,
  createBookingRequestSchema,
  isCheckInInFutureUtc,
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
    expect(MAX_GUEST_NOTE_LENGTH).toBe(500);
    expect(BOOKING_EXPIRY_HOURS).toBe(24);
    expect(BOOKING_EXPIRY_MS).toBe(86_400_000);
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

interface OpenApiDocument {
  paths: Record<string, Record<string, { operationId?: string; responses?: Record<string, unknown> }>>;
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
    expect(tripsOp?.responses).toHaveProperty("200");
    expect(tripsOp?.responses).toHaveProperty("401");

    const detailOp = spec.paths["/api/v1/bookings/{bookingId}"]?.get;
    expect(detailOp?.operationId).toBe("getGuestBookingDetail");
    for (const status of ["200", "400", "401", "403", "404"]) {
      expect(detailOp?.responses).toHaveProperty(status);
    }

    expect(spec.components.schemas.BookingStatus?.enum).toEqual([...BOOKING_STATUSES]);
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

    const summarySchema = spec.components.schemas.GuestBookingSummary;
    expect(summarySchema?.required).toHaveLength(16);
    expect(summarySchema?.properties?.total_price_cents?.format).toBe("int64");

    const detailSchema = spec.components.schemas.GuestBookingDetail;
    expect(detailSchema?.required).toHaveLength(24);
    expect(detailSchema?.properties?.total_price_cents?.format).toBe("int64");
    expect(detailSchema?.properties?.cancel_penalty_cents?.format).toBe("int64");
  });
});
