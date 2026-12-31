import { describe, expect, it } from "vitest";
import { publicListingsResponseSchema } from "@/lib/api/listings";
import {
  CANCELLATION_POLICY_DESCRIPTIONS,
  MAX_STAY_NIGHTS,
  PUBLIC_LISTING_SORTS,
  PUBLIC_LISTING_SORT_LABELS,
  QUOTE_REASON_CODES,
  buildListingDetailHref,
  buildPublicCalendarMonthGrid,
  buildPublicListingsQueryString,
  calculateStayNights,
  fetchListingQuote,
  fetchPublicListingDetail,
  parseSearchFiltersFromParams,
  publicListingDetailResponseSchema,
  searchPublicListings,
} from "@/lib/api/search";
import type {
  ListingQuote,
  PublicListingDetail,
  PublicListingDetailResponse,
  PublicListingSummary,
} from "@/types/api";

const LISTING_ID = "11111111-1111-4111-8111-111111111111";
const HOST_ID = "22222222-2222-4222-8222-222222222222";
const PHOTO_ID = "33333333-3333-4333-8333-333333333333";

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

function makePublicListingSummary(
  overrides: Partial<PublicListingSummary> = {},
): PublicListingSummary {
  return {
    id: LISTING_ID,
    host_id: HOST_ID,
    title: "Sunny Downtown Loft",
    description: "Bright loft with a dedicated workspace near transit.",
    property_type: "apartment",
    city: "Seattle",
    neighborhood: "Belltown",
    house_rules: "No smoking indoors.",
    max_guests: 4,
    bedrooms: 1,
    beds: 2,
    bathrooms: 1.5,
    amenities: ["wifi", "kitchen", "workspace"],
    nightly_price_cents: 12000,
    cleaning_fee_cents: 2500,
    min_nights: 2,
    cancellation_policy: "flexible",
    status: "published",
    avg_rating: 4.8,
    review_count: 14,
    is_favorited: false,
    photos: [
      {
        id: PHOTO_ID,
        listing_id: LISTING_ID,
        url: "/uploads/listings/cover.jpg",
        sort_order: 0,
        created_at: "2027-01-10T10:00:00.000Z",
      },
    ],
    created_at: "2027-01-10T10:00:00.000Z",
    updated_at: "2027-01-11T10:00:00.000Z",
    ...overrides,
  };
}

function makePublicListingDetail(
  overrides: Partial<PublicListingDetail> = {},
): PublicListingDetail {
  return {
    ...makePublicListingSummary(),
    host: {
      id: HOST_ID,
      full_name: "Alex Rivera",
      avatar_url: "/uploads/avatars/alex.jpg",
    },
    ...overrides,
  };
}

function makeQuote(overrides: Partial<ListingQuote> = {}): ListingQuote {
  return {
    listing_id: LISTING_ID,
    check_in: "2027-06-10",
    check_out: "2027-06-13",
    guests: 2,
    nights: 3,
    nightly_price_cents: 12000,
    subtotal_cents: 36000,
    cleaning_fee_cents: 2500,
    total_price_cents: 38500,
    available: true,
    unavailable_dates: [],
    reasons: [],
    ...overrides,
  };
}

describe("search constants and pure helpers", () => {
  it("exports expected sort options, quote reason codes, and English descriptions", () => {
    expect(PUBLIC_LISTING_SORTS).toEqual([
      "newest",
      "price_asc",
      "price_desc",
      "rating_desc",
    ]);
    expect(PUBLIC_LISTING_SORT_LABELS).toEqual({
      newest: "Newest",
      price_asc: "Price: Low to High",
      price_desc: "Price: High to Low",
      rating_desc: "Top rated",
    });
    expect(QUOTE_REASON_CODES).toEqual([
      "DATES_UNAVAILABLE",
      "BELOW_MIN_NIGHTS",
      "EXCEEDS_MAX_GUESTS",
    ]);
    expect(MAX_STAY_NIGHTS).toBe(365);
    expect(CANCELLATION_POLICY_DESCRIPTIONS.flexible).toContain("24 hours");
    expect(CANCELLATION_POLICY_DESCRIPTIONS.moderate).toContain("5 days");
    expect(CANCELLATION_POLICY_DESCRIPTIONS.strict).toContain("48 hours");
    expect(CANCELLATION_POLICY_DESCRIPTIONS.strict).toContain("14 days");
  });

  it("calculates UTC stay nights for valid half-open ranges and rejects invalid ranges", () => {
    expect(calculateStayNights("2027-06-10", "2027-06-11")).toBe(1);
    expect(calculateStayNights("2027-06-10", "2027-06-13")).toBe(3);
    // Leap-year transition across Feb 28 -> Mar 2 in 2028 is 3 nights.
    expect(calculateStayNights("2028-02-28", "2028-03-02")).toBe(3);
    // Non-leap-year transition across Feb 28 -> Mar 2 in 2027 is 2 nights.
    expect(calculateStayNights("2027-02-28", "2027-03-02")).toBe(2);

    expect(calculateStayNights("2027-06-10", "2027-06-10")).toBeNull();
    expect(calculateStayNights("2027-06-13", "2027-06-10")).toBeNull();
    expect(calculateStayNights("2027-02-29", "2027-03-02")).toBeNull();
    expect(calculateStayNights("invalid", "2027-06-13")).toBeNull();
  });

  it("builds clean query strings and omits default newest sort or empty fields", () => {
    expect(buildPublicListingsQueryString({})).toBe("");
    expect(buildPublicListingsQueryString({ q: "   ", sort: "newest" })).toBe(
      "",
    );

    const query = buildPublicListingsQueryString({
      q: "  Seattle  ",
      check_in: "2027-06-10",
      check_out: "2027-06-13",
      guests: 3,
      min_price_cents: 8000,
      max_price_cents: 25000,
      property_type: "apartment",
      amenities: ["wifi", "kitchen", "wifi"],
      sort: "price_asc",
    });

    const params = new URLSearchParams(query);
    expect(params.get("q")).toBe("Seattle");
    expect(params.get("check_in")).toBe("2027-06-10");
    expect(params.get("check_out")).toBe("2027-06-13");
    expect(params.get("guests")).toBe("3");
    expect(params.get("min_price_cents")).toBe("8000");
    expect(params.get("max_price_cents")).toBe("25000");
    expect(params.get("property_type")).toBe("apartment");
    expect(params.get("amenities")).toBe("wifi,kitchen");
    expect(params.get("sort")).toBe("price_asc");
  });

  it("parses valid URL/SSR search parameters and safely drops malformed or inverted ones", () => {
    expect(
      parseSearchFiltersFromParams({
        q: "  Belltown ",
        check_in: "2027-06-10",
        check_out: "2027-06-13",
        guests: "4",
        min_price_cents: "10000",
        max_price_cents: "20000",
        property_type: "villa",
        amenities: ["wifi,kitchen", "pool,wifi,invalid"],
        sort: "rating_desc",
      }),
    ).toEqual({
      q: "Belltown",
      check_in: "2027-06-10",
      check_out: "2027-06-13",
      guests: 4,
      min_price_cents: 10000,
      max_price_cents: 20000,
      property_type: "villa",
      amenities: ["wifi", "kitchen", "pool"],
      sort: "rating_desc",
    });

    // Incomplete dates, reversed dates, inverted price range, invalid numbers, and unknown enums are ignored.
    expect(
      parseSearchFiltersFromParams({
        q: "bad\0query",
        check_in: "2027-06-10",
        guests: "2.5",
        min_price_cents: "25000",
        max_price_cents: "10000",
        property_type: "castle",
        amenities: "unknown",
        sort: "random",
      }),
    ).toEqual({});

    expect(
      parseSearchFiltersFromParams({
        check_in: "2027-06-15",
        check_out: "2027-06-12",
      }),
    ).toEqual({});
  });

  it("builds detail href carrying valid stay dates and guest count only", () => {
    expect(buildListingDetailHref(LISTING_ID)).toBe(`/listings/${LISTING_ID}`);
    expect(
      buildListingDetailHref(LISTING_ID, {
        check_in: "2027-06-10",
        check_out: "2027-06-13",
        guests: 2,
      }),
    ).toBe(
      `/listings/${LISTING_ID}?check_in=2027-06-10&check_out=2027-06-13&guests=2`,
    );

    // Incomplete or reversed dates are omitted while valid guests stays.
    expect(
      buildListingDetailHref(LISTING_ID, {
        check_in: "2027-06-10",
        guests: 3,
      }),
    ).toBe(`/listings/${LISTING_ID}?guests=3`);

    expect(
      buildListingDetailHref(LISTING_ID, {
        check_in: "2027-06-13",
        check_out: "2027-06-10",
      }),
    ).toBe(`/listings/${LISTING_ID}`);
  });

  it("builds Sunday-first 7-column public calendar grids with only available/unavailable states", () => {
    // 2028-02-01 is Tuesday (weekday 2), leap year with 29 days -> 2 leading + 29 + 4 trailing = 35 cells.
    const grid = buildPublicCalendarMonthGrid("2028-02", [
      "2028-02-14",
      "2028-02-29",
    ]);
    expect(grid).toHaveLength(35);
    expect(grid[0]).toBeNull();
    expect(grid[1]).toBeNull();
    expect(grid[2]).toEqual({ date: "2028-02-01", status: "available" });
    expect(grid[15]).toEqual({ date: "2028-02-14", status: "unavailable" });
    expect(grid[30]).toEqual({ date: "2028-02-29", status: "unavailable" });
    expect(grid[31]).toBeNull();
    expect(grid[34]).toBeNull();

    expect(() => buildPublicCalendarMonthGrid("2027-13", [])).toThrow(
      RangeError,
    );
    expect(() => buildPublicCalendarMonthGrid("0099-05", [])).toThrow(
      RangeError,
    );
  });
});

describe("public listing detail privacy schema guards", () => {
  it("accepts a clean PublicListingDetailResponse with or without unlocked address fields", () => {
    const publicPayload: PublicListingDetailResponse = {
      listing: makePublicListingDetail(),
      calendar: {
        month: "2027-06",
        unavailable_dates: ["2027-06-15", "2027-06-16"],
      },
      reviews: [],
    };
    expect(
      publicListingDetailResponseSchema.safeParse(publicPayload).success,
    ).toBe(true);

    const unlockedPayload: PublicListingDetailResponse = {
      listing: makePublicListingDetail({
        full_address: "420 Bell St, Apt 702, Seattle, WA",
        check_in_instructions: "Use keypad code 4812 at the main entrance.",
      }),
      calendar: {
        month: "2027-06",
        unavailable_dates: ["2027-06-15"],
      },
      reviews: [],
    };
    expect(
      publicListingDetailResponseSchema.safeParse(unlockedPayload).success,
    ).toBe(true);

    const unlockedNullInstructions: PublicListingDetailResponse = {
      listing: makePublicListingDetail({
        full_address: "420 Bell St, Apt 702, Seattle, WA",
        check_in_instructions: null,
      }),
      calendar: {
        month: "2027-06",
        unavailable_dates: [],
      },
      reviews: [],
    };
    expect(
      publicListingDetailResponseSchema.safeParse(unlockedNullInstructions)
        .success,
    ).toBe(true);
  });

  it("rejects host email/phone, block reasons, unknown detail keys, and address leaks in search summaries", () => {
    const basePayload = {
      listing: makePublicListingDetail(),
      calendar: {
        month: "2027-06",
        unavailable_dates: ["2027-06-15"],
      },
      reviews: [],
    };

    expect(
      publicListingDetailResponseSchema.safeParse({
        ...basePayload,
        listing: {
          ...basePayload.listing,
          host: {
            ...basePayload.listing.host,
            email: "host@example.com",
          },
        },
      }).success,
    ).toBe(false);

    expect(
      publicListingDetailResponseSchema.safeParse({
        ...basePayload,
        listing: {
          ...basePayload.listing,
          host: {
            ...basePayload.listing.host,
            phone: "+1-555-0100",
          },
        },
      }).success,
    ).toBe(false);

    expect(
      publicListingDetailResponseSchema.safeParse({
        ...basePayload,
        listing: {
          ...basePayload.listing,
          internal_secret: "not-allowed",
        },
      }).success,
    ).toBe(false);

    expect(
      publicListingDetailResponseSchema.safeParse({
        ...basePayload,
        calendar: {
          ...basePayload.calendar,
          reasons: { "2027-06-15": "Private owner trip" },
        },
      }).success,
    ).toBe(false);

    // Search list summaries (GET /api/v1/listings) must NEVER expose private address fields.
    expect(
      publicListingsResponseSchema.safeParse({
        listings: [
          {
            ...makePublicListingSummary(),
            full_address: "123 Secret St",
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      publicListingsResponseSchema.safeParse({
        listings: [
          {
            ...makePublicListingSummary(),
            check_in_instructions: "Lockbox code 9999",
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe("public search, detail, and quote API functions", () => {
  it("requests GET /api/v1/listings with encoded query params and returns parsed listings", async () => {
    const summary = makePublicListingSummary();
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ listings: [summary] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await searchPublicListings(
      {
        q: "Seattle",
        guests: 2,
        amenities: ["wifi", "kitchen"],
        sort: "price_asc",
      },
      {
        baseUrl: "http://localhost:23313/",
        fetchImpl: mockFetch,
      },
    );

    expect(result).toEqual({ ok: true, data: { listings: [summary] } });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      "http://localhost:23313/api/v1/listings?q=Seattle&guests=2&amenities=wifi%2Ckitchen&sort=price_asc",
    );
    expect(calls[0]?.init?.method).toBe("GET");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
  });

  it("returns 400 validation errors from searchPublicListings", async () => {
    const { mockFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid search filters.",
              details: {
                issues: [
                  {
                    path: "check_out",
                    message: "Check-out date must be after check-in date.",
                  },
                ],
              },
            },
          }),
          {
            status: 400,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const result = await searchPublicListings(
      { check_in: "2027-06-15", check_out: "2027-06-10" },
      { fetchImpl: mockFetch },
    );

    expect(result).toEqual({
      ok: false,
      kind: "api",
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Invalid search filters.",
      details: {
        issues: [
          {
            path: "check_out",
            message: "Check-out date must be after check-in date.",
          },
        ],
      },
      fieldErrors: {
        check_out: "Check-out date must be after check-in date.",
      },
    });
  });

  it("requests GET /api/v1/listings/:id with optional month and handles 200 and 404", async () => {
    const detailResponse: PublicListingDetailResponse = {
      listing: makePublicListingDetail(),
      calendar: {
        month: "2027-06",
        unavailable_dates: ["2027-06-15"],
      },
      reviews: [],
    };

    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify(detailResponse), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await fetchPublicListingDetail(LISTING_ID, "2027-06", {
      baseUrl: "http://localhost:23313",
      fetchImpl: mockFetch,
    });
    expect(okResult).toEqual({ ok: true, data: detailResponse });
    expect(calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/listings/${LISTING_ID}?month=2027-06`,
    );

    const { mockFetch: notFoundFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "NOT_FOUND",
              message: "Listing not found.",
            },
          }),
          {
            status: 404,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const notFoundResult = await fetchPublicListingDetail(
      LISTING_ID,
      undefined,
      { fetchImpl: notFoundFetch },
    );
    expect(notFoundResult).toEqual({
      ok: false,
      kind: "api",
      status: 404,
      code: "NOT_FOUND",
      message: "Listing not found.",
      details: undefined,
      fieldErrors: {},
    });
  });

  it("requests GET /api/v1/listings/:id/quote and validates available and unavailable quotes", async () => {
    const unavailableQuote = makeQuote({
      available: false,
      unavailable_dates: ["2027-06-11"],
      reasons: [
        {
          code: "DATES_UNAVAILABLE",
          message: "One or more selected nights are unavailable.",
        },
        {
          code: "EXCEEDS_MAX_GUESTS",
          message: "This stay accommodates up to 4 guests.",
        },
      ],
    });

    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ quote: unavailableQuote }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await fetchListingQuote(
      LISTING_ID,
      { check_in: "2027-06-10", check_out: "2027-06-13", guests: 6 },
      { baseUrl: "http://localhost:23313", fetchImpl: mockFetch },
    );

    expect(result).toEqual({ ok: true, data: { quote: unavailableQuote } });
    expect(calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/listings/${LISTING_ID}/quote?check_in=2027-06-10&check_out=2027-06-13&guests=6`,
    );
  });

  it("maps network failures to kind=network and rethrows AbortError", async () => {
    const failingFetch: typeof fetch = async () => {
      throw new TypeError("Failed to fetch");
    };

    const networkResult = await searchPublicListings(
      {},
      { fetchImpl: failingFetch },
    );
    expect(networkResult).toEqual({
      ok: false,
      kind: "network",
      message:
        "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
    });

    const controller = new AbortController();
    controller.abort();
    const abortingFetch: typeof fetch = async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    };

    await expect(
      fetchListingQuote(
        LISTING_ID,
        { check_in: "2027-06-10", check_out: "2027-06-13", guests: 2 },
        { fetchImpl: abortingFetch, signal: controller.signal },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("accepts unlocked address fields on fetchPublicListingDetail with SSR Cookie forwarding and rejects leaked private fields", async () => {
    const unlockedDetail: PublicListingDetailResponse = {
      listing: makePublicListingDetail({
        full_address: "456 Private Way, Seattle, WA",
        check_in_instructions: "Door code 4411.",
      }),
      calendar: {
        month: "2027-06",
        unavailable_dates: [],
      },
      reviews: [],
    };

    const { calls, mockFetch: unlockedFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify(unlockedDetail), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const unlockedResult = await fetchPublicListingDetail(
      LISTING_ID,
      "2027-06",
      {
        baseUrl: "http://localhost:23313",
        headers: { Cookie: "mini_airbnb_session=confirmed-guest-token" },
        fetchImpl: unlockedFetch,
      },
    );
    expect(unlockedResult).toEqual({ ok: true, data: unlockedDetail });
    expect(new Headers(calls[0]?.init?.headers).get("Cookie")).toBe(
      "mini_airbnb_session=confirmed-guest-token",
    );

    const { mockFetch: leakedHostFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            listing: {
              ...makePublicListingDetail(),
              host: {
                ...makePublicListingDetail().host,
                email: "host@example.com",
              },
            },
            calendar: {
              month: "2027-06",
              unavailable_dates: [],
            },
            reviews: [],
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const leakedHostResult = await fetchPublicListingDetail(
      LISTING_ID,
      "2027-06",
      { fetchImpl: leakedHostFetch },
    );
    expect(leakedHostResult).toEqual({
      ok: false,
      kind: "api",
      status: 200,
      code: "INVALID_RESPONSE",
      message: "The API returned an unexpected response.",
      fieldErrors: {},
    });

    const { mockFetch: leakedSearchFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            listings: [
              {
                ...makePublicListingSummary(),
                full_address: "456 Private Way",
              },
            ],
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const leakedSearchResult = await searchPublicListings(
      {},
      { fetchImpl: leakedSearchFetch },
    );
    expect(leakedSearchResult).toEqual({
      ok: false,
      kind: "api",
      status: 200,
      code: "INVALID_RESPONSE",
      message: "The API returned an unexpected response.",
      fieldErrors: {},
    });
  });
});
