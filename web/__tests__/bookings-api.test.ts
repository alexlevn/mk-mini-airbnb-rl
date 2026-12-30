import { describe, expect, it } from "vitest";
import {
  BOOKING_STATUSES,
  BOOKING_STATUS_LABELS,
  CANCEL_PENALTY_TYPES,
  MAX_GUEST_NOTE_LENGTH,
  bookingListingSummarySchema,
  createBookingInputSchema,
  createBookingRequest,
  extractUnavailableDates,
  fetchGuestBookingDetail,
  fetchGuestTrips,
  formatUtcDateTime,
  guestBookingDetailSchema,
  guestTripsResponseSchema,
} from "@/lib/api/bookings";
import type { GuestBookingDetail, GuestBookingSummary } from "@/types/api";

const BOOKING_ID = "44444444-4444-4444-8444-444444444444";
const LISTING_ID = "11111111-1111-4111-8111-111111111111";
const GUEST_ID = "33333333-3333-4333-8333-333333333333";
const HOST_ID = "22222222-2222-4222-8222-222222222222";

interface CapturedRequest {
  url: string;
  init?: RequestInit;
}

function createMockFetch(
  responseFactory: (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => Response | Promise<Response>,
) {
  const calls: CapturedRequest[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return responseFactory(input, init);
  };
  return { calls, mockFetch };
}

function makeGuestBookingSummary(
  overrides: Partial<GuestBookingSummary> = {},
): GuestBookingSummary {
  return {
    id: BOOKING_ID,
    listing_id: LISTING_ID,
    guest_id: GUEST_ID,
    check_in: "2027-06-10",
    check_out: "2027-06-13",
    nights: 3,
    guests_count: 2,
    nightly_price_snapshot_cents: 12000,
    cleaning_fee_snapshot_cents: 3500,
    total_price_cents: 39500,
    cancellation_policy_snapshot: "moderate",
    status: "pending",
    expires_at: "2027-06-09T14:05:00.000Z",
    created_at: "2027-06-08T14:05:00.000Z",
    listing: {
      id: LISTING_ID,
      title: "Harbor View Loft",
      property_type: "apartment",
      city: "Seattle",
      neighborhood: "Belltown",
      cover_photo_url: "/uploads/listings/cover.jpg",
    },
    host: {
      id: HOST_ID,
      full_name: "Elena Harbor",
      avatar_url: "/uploads/avatars/elena.jpg",
    },
    ...overrides,
  };
}

function makeGuestBookingDetail(
  overrides: Partial<GuestBookingDetail> = {},
): GuestBookingDetail {
  return {
    ...makeGuestBookingSummary(),
    guest_note: "Arriving around 4 PM.",
    host_decline_reason: null,
    cancel_reason: null,
    cancel_penalty_type: null,
    cancel_penalty_cents: null,
    confirmed_at: null,
    cancelled_at: null,
    updated_at: "2027-06-08T14:05:00.000Z",
    ...overrides,
  };
}

describe("booking constants, formatters, and schemas", () => {
  it("exports expected booking statuses, penalty types, and English labels", () => {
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
    expect(BOOKING_STATUS_LABELS).toEqual({
      pending: "Pending approval",
      confirmed: "Confirmed",
      declined: "Declined",
      cancelled_by_guest: "Cancelled by guest",
      cancelled_by_host: "Cancelled by host",
      expired: "Expired",
      completed: "Completed",
    });
  });

  it("formats ISO UTC timestamps as MMM D, YYYY, HH:mm UTC including midnight", () => {
    expect(formatUtcDateTime("2027-06-09T14:05:00.000Z")).toBe(
      "Jun 9, 2027, 14:05 UTC",
    );
    expect(formatUtcDateTime("2027-06-10T00:00:00.000Z")).toBe(
      "Jun 10, 2027, 00:00 UTC",
    );
    expect(formatUtcDateTime("2027-12-31T23:59:00Z")).toBe(
      "Dec 31, 2027, 23:59 UTC",
    );
    expect(() => formatUtcDateTime("")).toThrow(RangeError);
    expect(() => formatUtcDateTime("not-a-date")).toThrow(RangeError);
  });

  it("extracts valid, deduplicated ISO unavailable_dates from 409 details", () => {
    expect(extractUnavailableDates(undefined)).toEqual([]);
    expect(extractUnavailableDates({})).toEqual([]);
    expect(
      extractUnavailableDates({
        unavailable_dates: [
          "2027-06-15",
          " 2027-06-16 ",
          "2027-06-15",
          "2027-02-29",
          123,
          "bad-date",
        ],
      }),
    ).toEqual(["2027-06-15", "2027-06-16"]);
  });

  it("validates createBookingInputSchema and normalizes blank guest notes to null", () => {
    const valid = createBookingInputSchema.safeParse({
      listing_id: LISTING_ID,
      check_in: "2027-06-10",
      check_out: "2027-06-13",
      guests_count: 2,
      guest_note: "  Arriving late evening.  ",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.guest_note).toBe("Arriving late evening.");
    }

    const blankNote = createBookingInputSchema.safeParse({
      listing_id: LISTING_ID,
      check_in: "2027-06-10",
      check_out: "2027-06-11",
      guests_count: 1,
      guest_note: "    ",
    });
    expect(blankNote.success).toBe(true);
    if (blankNote.success) {
      expect(blankNote.data.guest_note).toBeNull();
    }

    const omittedNote = createBookingInputSchema.safeParse({
      listing_id: LISTING_ID,
      check_in: "2027-06-10",
      check_out: "2027-06-11",
      guests_count: 1,
    });
    expect(omittedNote.success).toBe(true);
    if (omittedNote.success) {
      expect(omittedNote.data.guest_note).toBeNull();
    }

    expect(
      createBookingInputSchema.safeParse({
        listing_id: "not-a-uuid",
        check_in: "2027-06-10",
        check_out: "2027-06-12",
        guests_count: 2,
      }).success,
    ).toBe(false);

    expect(
      createBookingInputSchema.safeParse({
        listing_id: LISTING_ID,
        check_in: "2027-06-12",
        check_out: "2027-06-12",
        guests_count: 2,
      }).success,
    ).toBe(false);

    expect(
      createBookingInputSchema.safeParse({
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2028-06-11",
        guests_count: 2,
      }).success,
    ).toBe(false);

    expect(
      createBookingInputSchema.safeParse({
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-12",
        guests_count: 0,
      }).success,
    ).toBe(false);

    expect(
      createBookingInputSchema.safeParse({
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-12",
        guests_count: 51,
      }).success,
    ).toBe(false);

    expect(
      createBookingInputSchema.safeParse({
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-12",
        guests_count: 2,
        guest_note: "a".repeat(MAX_GUEST_NOTE_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      createBookingInputSchema.safeParse({
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-12",
        guests_count: 2,
        guest_note: "Hello\0World",
      }).success,
    ).toBe(false);
  });

  it("strictly rejects payloads leaking private address, check-in instructions, or host contact fields", () => {
    const validDetail = makeGuestBookingDetail();
    expect(guestBookingDetailSchema.safeParse(validDetail).success).toBe(true);
    expect(
      guestTripsResponseSchema.safeParse({
        trips: [makeGuestBookingSummary()],
      }).success,
    ).toBe(true);

    expect(
      bookingListingSummarySchema.safeParse({
        ...validDetail.listing,
        full_address: "123 Secret St",
      }).success,
    ).toBe(false);

    expect(
      bookingListingSummarySchema.safeParse({
        ...validDetail.listing,
        check_in_instructions: "Key under mat",
      }).success,
    ).toBe(false);

    expect(
      guestBookingDetailSchema.safeParse({
        ...validDetail,
        listing: {
          ...validDetail.listing,
          full_address: "123 Secret St",
        },
      }).success,
    ).toBe(false);

    expect(
      guestBookingDetailSchema.safeParse({
        ...validDetail,
        host: {
          ...validDetail.host,
          email: "host@example.com",
        },
      }).success,
    ).toBe(false);

    expect(
      guestBookingDetailSchema.safeParse({
        ...validDetail,
        host: {
          ...validDetail.host,
          phone: "+1-555-0100",
        },
      }).success,
    ).toBe(false);

    expect(
      guestTripsResponseSchema.safeParse({
        trips: [
          {
            ...makeGuestBookingSummary(),
            listing: {
              ...validDetail.listing,
              check_in_instructions: "Door code 1234",
            },
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe("booking API clients", () => {
  it("submits POST /api/v1/bookings with credentials include and parses 201 detail", async () => {
    const booking = makeGuestBookingDetail();
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ booking }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await createBookingRequest(
      {
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-13",
        guests_count: 2,
        guest_note: "Arriving around 4 PM.",
      },
      {
        baseUrl: "http://127.0.0.1:23313/",
        fetchImpl: mockFetch,
      },
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://127.0.0.1:23313/api/v1/bookings");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(result).toEqual({
      ok: true,
      data: { booking },
    });
  });

  it("maps 400, 401, 403, 404, and 409 API errors on createBookingRequest", async () => {
    const errorCases = [
      {
        status: 400,
        code: "BELOW_MIN_NIGHTS",
        message: "This stay requires at least 2 nights.",
        details: { min_nights: 2, nights: 1 },
      },
      {
        status: 401,
        code: "UNAUTHORIZED",
        message: "Authentication required.",
      },
      {
        status: 403,
        code: "SELF_BOOKING_NOT_ALLOWED",
        message: "Hosts cannot book their own listing.",
      },
      {
        status: 404,
        code: "NOT_FOUND",
        message: "Listing not found.",
      },
      {
        status: 409,
        code: "BOOKING_DATES_UNAVAILABLE",
        message: "Selected dates are no longer available.",
        details: { unavailable_dates: ["2027-06-15", "2027-06-16"] },
      },
    ];

    for (const testCase of errorCases) {
      const { mockFetch } = createMockFetch(
        () =>
          new Response(
            JSON.stringify({
              error: {
                code: testCase.code,
                message: testCase.message,
                ...(testCase.details ? { details: testCase.details } : {}),
              },
            }),
            {
              status: testCase.status,
              headers: { "Content-Type": "application/json" },
            },
          ),
      );

      const result = await createBookingRequest(
        {
          listing_id: LISTING_ID,
          check_in: "2027-06-15",
          check_out: "2027-06-17",
          guests_count: 2,
          guest_note: null,
        },
        {
          baseUrl: "http://127.0.0.1:23313",
          fetchImpl: mockFetch,
        },
      );

      expect(result.ok).toBe(false);
      if (!result.ok && result.kind === "api") {
        expect(result.status).toBe(testCase.status);
        expect(result.code).toBe(testCase.code);
        expect(result.message).toBe(testCase.message);
        if (testCase.status === 409) {
          expect(extractUnavailableDates(result.details)).toEqual([
            "2027-06-15",
            "2027-06-16",
          ]);
        }
      }
    }
  });

  it("fetches GET /api/v1/bookings/trips with SSR Cookie header forwarding", async () => {
    const trip = makeGuestBookingSummary();
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ trips: [trip] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await fetchGuestTrips({
      baseUrl: "http://127.0.0.1:23313",
      headers: { Cookie: "mini_airbnb_session=test-token" },
      fetchImpl: mockFetch,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://127.0.0.1:23313/api/v1/bookings/trips");
    expect(calls[0]?.init?.method).toBe("GET");
    expect(new Headers(calls[0]?.init?.headers).get("Cookie")).toBe(
      "mini_airbnb_session=test-token",
    );
    expect(result).toEqual({
      ok: true,
      data: { trips: [trip] },
    });
  });

  it("fetches GET /api/v1/bookings/:id and handles 401/403/404 and invalid response shape", async () => {
    const booking = makeGuestBookingDetail();
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ booking }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await fetchGuestBookingDetail(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: mockFetch,
    });

    expect(calls[0]?.url).toBe(
      `http://127.0.0.1:23313/api/v1/bookings/${BOOKING_ID}`,
    );
    expect(okResult).toEqual({
      ok: true,
      data: { booking },
    });

    const forbiddenFetch = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "FORBIDDEN",
              message: "You do not have access to this booking.",
            },
          }),
          {
            status: 403,
            headers: { "Content-Type": "application/json" },
          },
        ),
    ).mockFetch;

    const forbiddenResult = await fetchGuestBookingDetail(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: forbiddenFetch,
    });
    expect(forbiddenResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 403,
      code: "FORBIDDEN",
    });

    // Leaked private fields must be rejected as INVALID_RESPONSE.
    const leakedFetch = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            booking: {
              ...booking,
              listing: {
                ...booking.listing,
                full_address: "901 Secret Ave",
              },
            },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    ).mockFetch;

    const leakedResult = await fetchGuestBookingDetail(BOOKING_ID, {
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: leakedFetch,
    });
    expect(leakedResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 200,
      code: "INVALID_RESPONSE",
    });
  });

  it("distinguishes network failures from intentional aborts", async () => {
    const offlineResult = await createBookingRequest(
      {
        listing_id: LISTING_ID,
        check_in: "2027-06-10",
        check_out: "2027-06-13",
        guests_count: 2,
      },
      {
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: async () => {
          throw new TypeError("fetch failed");
        },
      },
    );

    expect(offlineResult).toEqual({
      ok: false,
      kind: "network",
      message:
        "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
    });

    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchGuestTrips({
        baseUrl: "http://127.0.0.1:23313",
        signal: controller.signal,
        fetchImpl: async () => {
          throw new DOMException("The operation was aborted.", "AbortError");
        },
      }),
    ).rejects.toThrow();
  });
});
