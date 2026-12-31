import { describe, expect, it } from "vitest";
import {
  FAVORITES_UPDATED_EVENT,
  addFavorite,
  addFavoriteResponseSchema,
  dispatchFavoritesUpdated,
  favoriteItemSchema,
  favoritesListResponseSchema,
  fetchFavorites,
  removeFavorite,
  removeFavoriteResponseSchema,
  type FavoritesUpdatedEventDetail,
} from "@/lib/api/favorites";
import {
  MAX_HOST_REPLY_LENGTH,
  MAX_REVIEW_COMMENT_LENGTH,
  MAX_REVIEW_RATING,
  MIN_REVIEW_COMMENT_LENGTH,
  MIN_REVIEW_RATING,
  createBookingReview,
  createBookingReviewInputSchema,
  createBookingReviewResponseSchema,
  fetchHostReviews,
  hostReviewItemSchema,
  hostReviewListingSummarySchema,
  hostReviewsResponseSchema,
  listingRatingSummarySchema,
  replyToReview,
  replyToReviewInputSchema,
  replyToReviewResponseSchema,
  reviewAuthorSchema,
  reviewItemSchema,
} from "@/lib/api/reviews";
import type {
  FavoriteItem,
  HostReviewItem,
  ListingRatingSummary,
  PublicListingSummary,
  ReviewItem,
} from "@/types/api";

const LISTING_ID = "11111111-1111-4111-8111-111111111111";
const HOST_ID = "22222222-2222-4222-8222-222222222222";
const GUEST_ID = "33333333-3333-4333-8333-333333333333";
const BOOKING_ID = "44444444-4444-4444-8444-444444444444";
const REVIEW_ID = "55555555-5555-4555-8555-555555555555";
const PHOTO_ID = "66666666-6666-4666-8666-666666666666";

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
    title: "Harbor View Loft",
    description: "Bright waterfront apartment with fast Wi-Fi.",
    property_type: "apartment",
    city: "Seattle",
    neighborhood: "Belltown",
    house_rules: "Quiet hours after 10 PM.",
    max_guests: 4,
    bedrooms: 1,
    beds: 2,
    bathrooms: 1.5,
    amenities: ["wifi", "kitchen", "workspace"],
    nightly_price_cents: 14500,
    cleaning_fee_cents: 3000,
    min_nights: 2,
    cancellation_policy: "moderate",
    status: "published",
    avg_rating: 4.5,
    review_count: 2,
    is_favorited: true,
    photos: [
      {
        id: PHOTO_ID,
        listing_id: LISTING_ID,
        url: `/uploads/listings/${PHOTO_ID}.jpg`,
        sort_order: 0,
        created_at: "2027-05-01T10:00:00.000Z",
      },
    ],
    created_at: "2027-05-01T10:00:00.000Z",
    updated_at: "2027-05-02T10:00:00.000Z",
    ...overrides,
  };
}

function makeFavoriteItem(overrides: Partial<FavoriteItem> = {}): FavoriteItem {
  return {
    listing: makePublicListingSummary(),
    favorited_at: "2027-05-03T12:00:00.000Z",
    ...overrides,
  };
}

function makeReviewItem(overrides: Partial<ReviewItem> = {}): ReviewItem {
  return {
    id: REVIEW_ID,
    booking_id: BOOKING_ID,
    listing_id: LISTING_ID,
    guest_id: GUEST_ID,
    rating: 5,
    comment: "Spotless loft with stunning harbor views and super smooth check-in.",
    host_reply: null,
    host_replied_at: null,
    created_at: "2027-05-15T09:00:00.000Z",
    guest: {
      id: GUEST_ID,
      full_name: "Jordan Guest",
      avatar_url: "/uploads/avatars/jordan.jpg",
    },
    ...overrides,
  };
}

function makeHostReviewItem(
  overrides: Partial<HostReviewItem> = {},
): HostReviewItem {
  return {
    ...makeReviewItem(),
    listing: {
      id: LISTING_ID,
      title: "Harbor View Loft",
      city: "Seattle",
      neighborhood: "Belltown",
      cover_photo_url: `/uploads/listings/${PHOTO_ID}.jpg`,
    },
    ...overrides,
  };
}

function makeListingRatingSummary(
  overrides: Partial<ListingRatingSummary> = {},
): ListingRatingSummary {
  return {
    listing_id: LISTING_ID,
    avg_rating: 4.5,
    review_count: 2,
    ...overrides,
  };
}

describe("favorites and reviews constants and strict schemas", () => {
  it("exports expected validation constants and event name", () => {
    expect(MIN_REVIEW_RATING).toBe(1);
    expect(MAX_REVIEW_RATING).toBe(5);
    expect(MIN_REVIEW_COMMENT_LENGTH).toBe(10);
    expect(MAX_REVIEW_COMMENT_LENGTH).toBe(1500);
    expect(MAX_HOST_REPLY_LENGTH).toBe(1000);
    expect(FAVORITES_UPDATED_EVENT).toBe("mini-airbnb:favorites-updated");
  });

  it("accepts valid favorites and reviews DTOs", () => {
    const favorite = makeFavoriteItem();
    const review = makeReviewItem();
    const repliedReview = makeReviewItem({
      host_reply: "Thank you for staying with us!",
      host_replied_at: "2027-05-16T08:30:00.000Z",
    });
    const hostReview = makeHostReviewItem();
    const ratingSummary = makeListingRatingSummary();

    expect(favoriteItemSchema.safeParse(favorite).success).toBe(true);
    expect(
      favoritesListResponseSchema.safeParse({ favorites: [favorite] }).success,
    ).toBe(true);
    expect(
      addFavoriteResponseSchema.safeParse({ favorite, is_favorited: true })
        .success,
    ).toBe(true);
    expect(
      removeFavoriteResponseSchema.safeParse({
        listing_id: LISTING_ID,
        is_favorited: false,
      }).success,
    ).toBe(true);

    expect(reviewAuthorSchema.safeParse(review.guest).success).toBe(true);
    expect(reviewItemSchema.safeParse(review).success).toBe(true);
    expect(reviewItemSchema.safeParse(repliedReview).success).toBe(true);
    expect(
      hostReviewListingSummarySchema.safeParse(hostReview.listing).success,
    ).toBe(true);
    expect(hostReviewItemSchema.safeParse(hostReview).success).toBe(true);
    expect(listingRatingSummarySchema.safeParse(ratingSummary).success).toBe(
      true,
    );
    expect(
      listingRatingSummarySchema.safeParse({
        listing_id: LISTING_ID,
        avg_rating: null,
        review_count: 0,
      }).success,
    ).toBe(true);
    expect(
      createBookingReviewResponseSchema.safeParse({
        review,
        listing_rating: ratingSummary,
      }).success,
    ).toBe(true);
    expect(
      replyToReviewResponseSchema.safeParse({ review: repliedReview }).success,
    ).toBe(true);
    expect(
      hostReviewsResponseSchema.safeParse({ reviews: [hostReview] }).success,
    ).toBe(true);
  });

  it("rejects unknown fields, wrong booleans, and private fields (email, phone, full_address, check_in_instructions)", () => {
    const review = makeReviewItem();
    const hostReview = makeHostReviewItem();
    const favorite = makeFavoriteItem();

    // Private contact details on review author or review root.
    expect(
      reviewAuthorSchema.safeParse({
        ...review.guest,
        email: "guest@example.com",
      }).success,
    ).toBe(false);
    expect(
      reviewAuthorSchema.safeParse({
        ...review.guest,
        phone: "+1-555-0199",
      }).success,
    ).toBe(false);
    expect(
      reviewItemSchema.safeParse({
        ...review,
        guest: { ...review.guest, email: "guest@example.com" },
      }).success,
    ).toBe(false);
    expect(
      reviewItemSchema.safeParse({
        ...review,
        phone: "+1-555-0199",
      }).success,
    ).toBe(false);
    expect(
      reviewItemSchema.safeParse({
        ...review,
        comment: " ".repeat(12),
      }).success,
    ).toBe(false);
    expect(
      reviewItemSchema.safeParse({
        ...review,
        host_reply: "   ",
      }).success,
    ).toBe(false);

    // Private listing address fields on HostReviewListingSummary and FavoriteItem.
    expect(
      hostReviewListingSummarySchema.safeParse({
        ...hostReview.listing,
        full_address: "123 Secret Street",
      }).success,
    ).toBe(false);
    expect(
      hostReviewListingSummarySchema.safeParse({
        ...hostReview.listing,
        check_in_instructions: "Door code 4321",
      }).success,
    ).toBe(false);
    expect(
      hostReviewItemSchema.safeParse({
        ...hostReview,
        listing: {
          ...hostReview.listing,
          full_address: "123 Secret Street",
        },
      }).success,
    ).toBe(false);
    expect(
      favoriteItemSchema.safeParse({
        ...favorite,
        listing: {
          ...favorite.listing,
          full_address: "123 Secret Street",
        },
      }).success,
    ).toBe(false);
    expect(
      favoriteItemSchema.safeParse({
        ...favorite,
        listing: {
          ...favorite.listing,
          check_in_instructions: "Keypad 9999",
        },
      }).success,
    ).toBe(false);

    // Wrong boolean literals and unexpected extra keys on response wrappers.
    expect(
      addFavoriteResponseSchema.safeParse({
        favorite,
        is_favorited: false,
      }).success,
    ).toBe(false);
    expect(
      removeFavoriteResponseSchema.safeParse({
        listing_id: LISTING_ID,
        is_favorited: true,
      }).success,
    ).toBe(false);
    expect(
      favoritesListResponseSchema.safeParse({
        favorites: [favorite],
        extra: "not-allowed",
      }).success,
    ).toBe(false);
    expect(
      createBookingReviewResponseSchema.safeParse({
        review,
        listing_rating: makeListingRatingSummary(),
        extra: true,
      }).success,
    ).toBe(false);
    expect(
      replyToReviewResponseSchema.safeParse({
        review,
        extra: true,
      }).success,
    ).toBe(false);
    expect(
      hostReviewsResponseSchema.safeParse({
        reviews: [hostReview],
        extra: true,
      }).success,
    ).toBe(false);
  });

  it("validates createBookingReviewInputSchema boundaries (1-5 int rating, 10-1500 code points, no NUL)", () => {
    const valid = createBookingReviewInputSchema.parse({
      rating: 5,
      comment: "  Great stay right by the waterfront!  ",
    });
    expect(valid).toEqual({
      rating: 5,
      comment: "Great stay right by the waterfront!",
    });

    // Exact code point boundaries including surrogate-pair emoji (10 and 1500 code points).
    expect(
      createBookingReviewInputSchema.safeParse({
        rating: 1,
        comment: "a".repeat(10),
      }).success,
    ).toBe(true);
    expect(
      createBookingReviewInputSchema.safeParse({
        rating: 4,
        comment: "⭐".repeat(10),
      }).success,
    ).toBe(true);
    expect(
      createBookingReviewInputSchema.safeParse({
        rating: 5,
        comment: "⭐".repeat(1500),
      }).success,
    ).toBe(true);

    // Invalid ratings.
    for (const badRating of [0, 6, 4.5, -1, Number.NaN]) {
      expect(
        createBookingReviewInputSchema.safeParse({
          rating: badRating,
          comment: "Clean and comfortable place.",
        }).success,
      ).toBe(false);
    }

    // Invalid comments: <10 after trim, 9 emoji (18 UTF-16 units but 9 code points), >1500, NUL byte, extra field.
    expect(
      createBookingReviewInputSchema.safeParse({
        rating: 5,
        comment: "   short   ",
      }).success,
    ).toBe(false);
    expect(
      createBookingReviewInputSchema.safeParse({
        rating: 5,
        comment: "   ".repeat(10),
      }).success,
    ).toBe(false);
    expect(
      createBookingReviewInputSchema.safeParse({
        rating: 5,
        comment: "🌟".repeat(9),
      }).success,
    ).toBe(false);
    expect(
      createBookingReviewInputSchema.safeParse({
        rating: 5,
        comment: "a".repeat(1501),
      }).success,
    ).toBe(false);
    expect(
      createBookingReviewInputSchema.safeParse({
        rating: 5,
        comment: "Great stay\0with null byte",
      }).success,
    ).toBe(false);
    expect(
      createBookingReviewInputSchema.safeParse({
        rating: 5,
        comment: "Clean and comfortable place.",
        extra: "not-allowed",
      }).success,
    ).toBe(false);
  });

  it("validates replyToReviewInputSchema boundaries (1-1000 code points, trimmed, no NUL)", () => {
    const valid = replyToReviewInputSchema.parse({
      host_reply: "  Thanks for staying!  ",
    });
    expect(valid).toEqual({
      host_reply: "Thanks for staying!",
    });

    expect(
      replyToReviewInputSchema.safeParse({ host_reply: "!" }).success,
    ).toBe(true);
    expect(
      replyToReviewInputSchema.safeParse({ host_reply: "🌟".repeat(1000) })
        .success,
    ).toBe(true);

    expect(
      replyToReviewInputSchema.safeParse({ host_reply: "" }).success,
    ).toBe(false);
    expect(
      replyToReviewInputSchema.safeParse({ host_reply: "     " }).success,
    ).toBe(false);
    expect(
      replyToReviewInputSchema.safeParse({ host_reply: "a".repeat(1001) })
        .success,
    ).toBe(false);
    expect(
      replyToReviewInputSchema.safeParse({ host_reply: "Thanks\0!" }).success,
    ).toBe(false);
    expect(
      replyToReviewInputSchema.safeParse({
        host_reply: "Thanks!",
        extra: true,
      }).success,
    ).toBe(false);
  });

  it("dispatches FAVORITES_UPDATED_EVENT safely in SSR and browser environments", () => {
    // Node environment without window must be a safe no-op.
    expect(() => dispatchFavoritesUpdated(LISTING_ID, true)).not.toThrow();

    const dispatched: Event[] = [];
    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      value: {
        dispatchEvent(event: Event) {
          dispatched.push(event);
          return true;
        },
      },
      configurable: true,
      writable: true,
    });

    try {
      dispatchFavoritesUpdated(LISTING_ID, false);
    } finally {
      if (originalWindow === undefined) {
        Reflect.deleteProperty(globalThis, "window");
      } else {
        Object.defineProperty(globalThis, "window", {
          value: originalWindow,
          configurable: true,
          writable: true,
        });
      }
    }

    expect(dispatched).toHaveLength(1);
    const event = dispatched[0] as CustomEvent<FavoritesUpdatedEventDetail>;
    expect(event.type).toBe(FAVORITES_UPDATED_EVENT);
    expect(event.detail).toEqual({
      listingId: LISTING_ID,
      isFavorited: false,
    });
  });
});

describe("favorites API client", () => {
  it("fetches GET /api/v1/favorites with credentials, forwards Cookie, and handles 401/INVALID_RESPONSE/network/AbortError", async () => {
    const favorite = makeFavoriteItem();
    const okMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ favorites: [favorite] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await fetchFavorites({
      baseUrl: "http://localhost:23313/",
      headers: { Cookie: "mini_airbnb_session=fav-token" },
      fetchImpl: okMock.mockFetch,
    });
    expect(okResult).toEqual({
      ok: true,
      data: { favorites: [favorite] },
    });
    expect(okMock.calls[0]?.url).toBe("http://localhost:23313/api/v1/favorites");
    expect(okMock.calls[0]?.init?.method).toBe("GET");
    expect(okMock.calls[0]?.init?.credentials).toBe("include");
    expect(okMock.calls[0]?.init?.cache).toBe("no-store");
    expect(new Headers(okMock.calls[0]?.init?.headers).get("Cookie")).toBe(
      "mini_airbnb_session=fav-token",
    );

    const unauthorizedMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "UNAUTHORIZED",
              message: "Authentication is required.",
              details: {},
            },
          }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(
      await fetchFavorites({ fetchImpl: unauthorizedMock.mockFetch }),
    ).toMatchObject({
      ok: false,
      kind: "api",
      status: 401,
      code: "UNAUTHORIZED",
    });

    const leakedMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            favorites: [
              {
                ...favorite,
                listing: {
                  ...favorite.listing,
                  full_address: "999 Private Ave",
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(
      await fetchFavorites({ fetchImpl: leakedMock.mockFetch }),
    ).toMatchObject({
      ok: false,
      kind: "api",
      status: 200,
      code: "INVALID_RESPONSE",
    });

    const failingFetch: typeof fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await fetchFavorites({ fetchImpl: failingFetch })).toMatchObject({
      ok: false,
      kind: "network",
    });

    const controller = new AbortController();
    controller.abort();
    const abortingFetch: typeof fetch = async () => {
      throw new DOMException("Aborted", "AbortError");
    };
    await expect(
      fetchFavorites({
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("calls PUT /api/v1/favorites/:listingId and handles 200, 400, 401, 404, network, and AbortError", async () => {
    const favorite = makeFavoriteItem();
    const okMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ favorite, is_favorited: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await addFavorite(LISTING_ID, {
      baseUrl: "http://localhost:23313",
      fetchImpl: okMock.mockFetch,
    });
    expect(okResult).toEqual({
      ok: true,
      data: { favorite, is_favorited: true },
    });
    expect(okMock.calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/favorites/${LISTING_ID}`,
    );
    expect(okMock.calls[0]?.init?.method).toBe("PUT");
    expect(okMock.calls[0]?.init?.credentials).toBe("include");

    const badIdMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid listing identifier.",
              details: {
                issues: [{ path: "listingId", message: "Invalid uuid" }],
              },
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(
      await addFavorite("not-a-uuid", { fetchImpl: badIdMock.mockFetch }),
    ).toMatchObject({
      ok: false,
      kind: "api",
      status: 400,
      code: "VALIDATION_ERROR",
      fieldErrors: { listingId: "Invalid uuid" },
    });

    const unauthorizedMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: { code: "UNAUTHORIZED", message: "Sign in required." },
          }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(
      await addFavorite(LISTING_ID, { fetchImpl: unauthorizedMock.mockFetch }),
    ).toMatchObject({
      ok: false,
      kind: "api",
      status: 401,
      code: "UNAUTHORIZED",
    });

    const notFoundMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: { code: "NOT_FOUND", message: "Listing not found." },
          }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(
      await addFavorite(LISTING_ID, { fetchImpl: notFoundMock.mockFetch }),
    ).toMatchObject({
      ok: false,
      kind: "api",
      status: 404,
      code: "NOT_FOUND",
    });

    const failingFetch: typeof fetch = async () => {
      throw new TypeError("Network down");
    };
    expect(
      await addFavorite(LISTING_ID, { fetchImpl: failingFetch }),
    ).toMatchObject({
      ok: false,
      kind: "network",
    });

    const controller = new AbortController();
    controller.abort();
    const abortingFetch: typeof fetch = async () => {
      throw new DOMException("Aborted", "AbortError");
    };
    await expect(
      addFavorite(LISTING_ID, {
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("calls DELETE /api/v1/favorites/:listingId and handles 200, 400, 401, network, and AbortError", async () => {
    const okMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({ listing_id: LISTING_ID, is_favorited: false }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const okResult = await removeFavorite(LISTING_ID, {
      baseUrl: "http://localhost:23313",
      fetchImpl: okMock.mockFetch,
    });
    expect(okResult).toEqual({
      ok: true,
      data: { listing_id: LISTING_ID, is_favorited: false },
    });
    expect(okMock.calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/favorites/${LISTING_ID}`,
    );
    expect(okMock.calls[0]?.init?.method).toBe("DELETE");
    expect(okMock.calls[0]?.init?.credentials).toBe("include");

    const badIdMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid listing identifier.",
              details: {
                issues: [{ path: "listingId", message: "Invalid uuid" }],
              },
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(
      await removeFavorite("bad-id", { fetchImpl: badIdMock.mockFetch }),
    ).toMatchObject({
      ok: false,
      kind: "api",
      status: 400,
      code: "VALIDATION_ERROR",
      fieldErrors: { listingId: "Invalid uuid" },
    });

    const unauthorizedMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: { code: "UNAUTHORIZED", message: "Sign in required." },
          }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(
      await removeFavorite(LISTING_ID, {
        fetchImpl: unauthorizedMock.mockFetch,
      }),
    ).toMatchObject({
      ok: false,
      kind: "api",
      status: 401,
      code: "UNAUTHORIZED",
    });

    const failingFetch: typeof fetch = async () => {
      throw new TypeError("Network error");
    };
    expect(
      await removeFavorite(LISTING_ID, { fetchImpl: failingFetch }),
    ).toMatchObject({
      ok: false,
      kind: "network",
    });

    const controller = new AbortController();
    controller.abort();
    const abortingFetch: typeof fetch = async () => {
      throw new DOMException("Aborted", "AbortError");
    };
    await expect(
      removeFavorite(LISTING_ID, {
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("reviews API client", () => {
  it("posts POST /api/v1/bookings/:bookingId/review and maps 201, 400, 401, 403, 404, 409, network, and AbortError", async () => {
    const review = makeReviewItem();
    const listingRating = makeListingRatingSummary();
    const okMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({ review, listing_rating: listingRating }),
          {
            status: 201,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const payload = {
      rating: 5,
      comment:
        "Spotless loft with stunning harbor views and super smooth check-in.",
    };
    const okResult = await createBookingReview(BOOKING_ID, payload, {
      baseUrl: "http://localhost:23313",
      fetchImpl: okMock.mockFetch,
    });
    expect(okResult).toEqual({
      ok: true,
      data: { review, listing_rating: listingRating },
    });
    expect(okMock.calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/bookings/${BOOKING_ID}/review`,
    );
    expect(okMock.calls[0]?.init?.method).toBe("POST");
    expect(okMock.calls[0]?.init?.credentials).toBe("include");
    expect(
      new Headers(okMock.calls[0]?.init?.headers).get("Content-Type"),
    ).toBe("application/json");
    expect(JSON.parse(String(okMock.calls[0]?.init?.body))).toEqual(payload);

    const validationMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid request payload.",
              details: {
                issues: [
                  {
                    path: "comment",
                    message: "Review comment must be at least 10 characters.",
                  },
                ],
              },
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(
      await createBookingReview(
        BOOKING_ID,
        { rating: 5, comment: "short" },
        { fetchImpl: validationMock.mockFetch },
      ),
    ).toMatchObject({
      ok: false,
      kind: "api",
      status: 400,
      code: "VALIDATION_ERROR",
      fieldErrors: {
        comment: "Review comment must be at least 10 characters.",
      },
    });

    for (const [status, code] of [
      [401, "UNAUTHORIZED"],
      [403, "FORBIDDEN"],
      [404, "NOT_FOUND"],
      [409, "BOOKING_NOT_COMPLETED"],
      [409, "REVIEW_ALREADY_EXISTS"],
    ] as const) {
      const errorMock = createMockFetch(
        () =>
          new Response(
            JSON.stringify({
              error: { code, message: `Error ${code}` },
            }),
            { status, headers: { "Content-Type": "application/json" } },
          ),
      );
      expect(
        await createBookingReview(BOOKING_ID, payload, {
          fetchImpl: errorMock.mockFetch,
        }),
      ).toMatchObject({
        ok: false,
        kind: "api",
        status,
        code,
      });
    }

    const failingFetch: typeof fetch = async () => {
      throw new TypeError("Offline");
    };
    expect(
      await createBookingReview(BOOKING_ID, payload, {
        fetchImpl: failingFetch,
      }),
    ).toMatchObject({
      ok: false,
      kind: "network",
    });

    const controller = new AbortController();
    controller.abort();
    const abortingFetch: typeof fetch = async () => {
      throw new DOMException("Aborted", "AbortError");
    };
    await expect(
      createBookingReview(BOOKING_ID, payload, {
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("posts POST /api/v1/reviews/:reviewId/reply and maps 200, 400, 401, 403, 404, 409, network, and AbortError", async () => {
    const repliedReview = makeReviewItem({
      host_reply: "Thank you for staying with us!",
      host_replied_at: "2027-05-16T08:30:00.000Z",
    });
    const okMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ review: repliedReview }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const payload = { host_reply: "Thank you for staying with us!" };
    const okResult = await replyToReview(REVIEW_ID, payload, {
      baseUrl: "http://localhost:23313",
      fetchImpl: okMock.mockFetch,
    });
    expect(okResult).toEqual({
      ok: true,
      data: { review: repliedReview },
    });
    expect(okMock.calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/reviews/${REVIEW_ID}/reply`,
    );
    expect(okMock.calls[0]?.init?.method).toBe("POST");
    expect(
      new Headers(okMock.calls[0]?.init?.headers).get("Content-Type"),
    ).toBe("application/json");
    expect(JSON.parse(String(okMock.calls[0]?.init?.body))).toEqual(payload);

    const validationMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid request payload.",
              details: {
                issues: [
                  {
                    path: "host_reply",
                    message: "Host reply cannot be empty.",
                  },
                ],
              },
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(
      await replyToReview(
        REVIEW_ID,
        { host_reply: "" },
        { fetchImpl: validationMock.mockFetch },
      ),
    ).toMatchObject({
      ok: false,
      kind: "api",
      status: 400,
      code: "VALIDATION_ERROR",
      fieldErrors: { host_reply: "Host reply cannot be empty." },
    });

    for (const [status, code] of [
      [401, "UNAUTHORIZED"],
      [403, "FORBIDDEN"],
      [404, "NOT_FOUND"],
      [409, "HOST_REPLY_ALREADY_EXISTS"],
    ] as const) {
      const errorMock = createMockFetch(
        () =>
          new Response(
            JSON.stringify({
              error: { code, message: `Error ${code}` },
            }),
            { status, headers: { "Content-Type": "application/json" } },
          ),
      );
      expect(
        await replyToReview(REVIEW_ID, payload, {
          fetchImpl: errorMock.mockFetch,
        }),
      ).toMatchObject({
        ok: false,
        kind: "api",
        status,
        code,
      });
    }

    const failingFetch: typeof fetch = async () => {
      throw new TypeError("Offline");
    };
    expect(
      await replyToReview(REVIEW_ID, payload, { fetchImpl: failingFetch }),
    ).toMatchObject({
      ok: false,
      kind: "network",
    });

    const controller = new AbortController();
    controller.abort();
    const abortingFetch: typeof fetch = async () => {
      throw new DOMException("Aborted", "AbortError");
    };
    await expect(
      replyToReview(REVIEW_ID, payload, {
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("fetches GET /api/v1/host/reviews with optional listing_id and handles 200, 400, 401, leaked data, network, and AbortError", async () => {
    const hostReview = makeHostReviewItem();
    const okMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ reviews: [hostReview] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const allResult = await fetchHostReviews({
      baseUrl: "http://localhost:23313",
      headers: { Cookie: "mini_airbnb_session=host-token" },
      fetchImpl: okMock.mockFetch,
    });
    expect(allResult).toEqual({
      ok: true,
      data: { reviews: [hostReview] },
    });
    expect(okMock.calls[0]?.url).toBe(
      "http://localhost:23313/api/v1/host/reviews",
    );
    expect(okMock.calls[0]?.init?.method).toBe("GET");
    expect(okMock.calls[0]?.init?.credentials).toBe("include");
    expect(new Headers(okMock.calls[0]?.init?.headers).get("Cookie")).toBe(
      "mini_airbnb_session=host-token",
    );

    // Filtered query encodes listing_id; blank listingId omits the query parameter.
    await fetchHostReviews({
      baseUrl: "http://localhost:23313",
      listingId: LISTING_ID,
      fetchImpl: okMock.mockFetch,
    });
    expect(okMock.calls[1]?.url).toBe(
      `http://localhost:23313/api/v1/host/reviews?listing_id=${LISTING_ID}`,
    );

    await fetchHostReviews({
      baseUrl: "http://localhost:23313",
      listingId: "   ",
      fetchImpl: okMock.mockFetch,
    });
    expect(okMock.calls[2]?.url).toBe(
      "http://localhost:23313/api/v1/host/reviews",
    );

    const badFilterMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid host reviews filter.",
              details: {
                issues: [
                  { path: "listing_id", message: "Invalid listing identifier." },
                ],
              },
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(
      await fetchHostReviews({
        listingId: "not-a-uuid",
        fetchImpl: badFilterMock.mockFetch,
      }),
    ).toMatchObject({
      ok: false,
      kind: "api",
      status: 400,
      code: "VALIDATION_ERROR",
      fieldErrors: { listing_id: "Invalid listing identifier." },
    });

    const unauthorizedMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: { code: "UNAUTHORIZED", message: "Authentication required." },
          }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(
      await fetchHostReviews({ fetchImpl: unauthorizedMock.mockFetch }),
    ).toMatchObject({
      ok: false,
      kind: "api",
      status: 401,
      code: "UNAUTHORIZED",
    });

    const leakedMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            reviews: [
              {
                ...hostReview,
                listing: {
                  ...hostReview.listing,
                  full_address: "Secret address",
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(
      await fetchHostReviews({ fetchImpl: leakedMock.mockFetch }),
    ).toMatchObject({
      ok: false,
      kind: "api",
      status: 200,
      code: "INVALID_RESPONSE",
    });

    const failingFetch: typeof fetch = async () => {
      throw new TypeError("Offline");
    };
    expect(
      await fetchHostReviews({ fetchImpl: failingFetch }),
    ).toMatchObject({
      ok: false,
      kind: "network",
    });

    const controller = new AbortController();
    controller.abort();
    const abortingFetch: typeof fetch = async () => {
      throw new DOMException("Aborted", "AbortError");
    };
    await expect(
      fetchHostReviews({
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
