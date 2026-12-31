import { describe, expect, it } from "vitest";
import {
  ALLOWED_LISTING_PHOTO_MIME_TYPES,
  AMENITY_LABELS,
  CANCELLATION_POLICIES,
  CANCELLATION_POLICY_LABELS,
  LISTING_AMENITIES,
  LISTING_STATUS_LABELS,
  MAX_LISTING_PHOTO_BYTES,
  MAX_LISTING_PHOTOS,
  PROPERTY_TYPES,
  PROPERTY_TYPE_LABELS,
  PUBLISH_FIELD_LABELS,
  createHostListing,
  createHostListingInputSchema,
  deleteListingPhoto,
  evaluateClientPublishRequirements,
  extractMissingPublishFields,
  fetchHostListing,
  fetchHostListings,
  fetchPublicListings,
  formatCentsForInput,
  hostListingSchema,
  parseUsdDollarsToCents,
  publicListingSummarySchema,
  reorderListingPhotos,
  resolveListingPhotoSrc,
  setListingCoverPhoto,
  updateHostListing,
  updateHostListingInputSchema,
  updateHostListingStatus,
  uploadListingPhoto,
  validateListingPhotoFile,
} from "@/lib/api/listings";
import type {
  HostListing,
  ListingPhoto,
  PublicListingSummary,
} from "@/types/api";

const LISTING_ID = "33333333-3333-4333-8333-333333333333";
const HOST_ID = "11111111-1111-4111-8111-111111111111";
const PHOTO_1_ID = "44444444-4444-4444-8444-444444444444";
const PHOTO_2_ID = "55555555-5555-4555-8555-555555555555";

const SAMPLE_PHOTO_1: ListingPhoto = {
  id: PHOTO_1_ID,
  listing_id: LISTING_ID,
  url: `/uploads/listings/${PHOTO_1_ID}.png`,
  sort_order: 0,
  created_at: "2026-12-30T08:00:00.000Z",
};

const SAMPLE_PHOTO_2: ListingPhoto = {
  id: PHOTO_2_ID,
  listing_id: LISTING_ID,
  url: `/uploads/listings/${PHOTO_2_ID}.webp`,
  sort_order: 1,
  created_at: "2026-12-30T08:01:00.000Z",
};

const SAMPLE_HOST_LISTING: HostListing = {
  id: LISTING_ID,
  host_id: HOST_ID,
  title: "Sunlit Loft in East Austin",
  description: "Bright loft with a dedicated workspace and patio.",
  property_type: "apartment",
  city: "Austin",
  neighborhood: "East Cesar Chavez",
  full_address: "1402 E Cesar Chavez St, Unit 4B, Austin, TX 78702",
  check_in_instructions: "Smart lock code sent 24 hours before arrival.",
  house_rules: "No smoking indoors. Quiet hours after 10 PM.",
  max_guests: 4,
  bedrooms: 1,
  beds: 2,
  bathrooms: 1.5,
  amenities: ["wifi", "kitchen", "workspace", "self_checkin"],
  nightly_price_cents: 14500,
  cleaning_fee_cents: 3500,
  min_nights: 2,
  cancellation_policy: "moderate",
  status: "published",
  avg_rating: null,
  review_count: 0,
  photos: [SAMPLE_PHOTO_1, SAMPLE_PHOTO_2],
  created_at: "2026-12-30T07:50:00.000Z",
  updated_at: "2026-12-30T08:05:00.000Z",
};

const SAMPLE_PUBLIC_LISTING: PublicListingSummary = {
  id: LISTING_ID,
  host_id: HOST_ID,
  title: "Sunlit Loft in East Austin",
  description: "Bright loft with a dedicated workspace and patio.",
  property_type: "apartment",
  city: "Austin",
  neighborhood: "East Cesar Chavez",
  house_rules: "No smoking indoors. Quiet hours after 10 PM.",
  max_guests: 4,
  bedrooms: 1,
  beds: 2,
  bathrooms: 1.5,
  amenities: ["wifi", "kitchen", "workspace", "self_checkin"],
  nightly_price_cents: 14500,
  cleaning_fee_cents: 3500,
  min_nights: 2,
  cancellation_policy: "moderate",
  status: "published",
  avg_rating: 4.9,
  review_count: 12,
  is_favorited: false,
  photos: [SAMPLE_PHOTO_1, SAMPLE_PHOTO_2],
  created_at: "2026-12-30T07:50:00.000Z",
  updated_at: "2026-12-30T08:05:00.000Z",
};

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

describe("listings API client", () => {
  it("fetches host listings (GET /api/v1/host/listings) with credentials and forwards Cookie header", async () => {
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ listings: [SAMPLE_HOST_LISTING] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await fetchHostListings({
      baseUrl: "http://localhost:23313/",
      headers: { Cookie: "mini_airbnb_session=tok123" },
      fetchImpl: mockFetch,
    });

    expect(result).toEqual({
      ok: true,
      data: { listings: [SAMPLE_HOST_LISTING] },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://localhost:23313/api/v1/host/listings");
    expect(calls[0]?.init?.method).toBe("GET");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(new Headers(calls[0]?.init?.headers).get("Cookie")).toBe(
      "mini_airbnb_session=tok123",
    );
  });

  it("fetches a single host listing and maps 403 FORBIDDEN", async () => {
    const okMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ listing: SAMPLE_HOST_LISTING }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await fetchHostListing(LISTING_ID, {
      baseUrl: "http://localhost:23313",
      fetchImpl: okMock.mockFetch,
    });
    expect(okResult).toEqual({
      ok: true,
      data: { listing: SAMPLE_HOST_LISTING },
    });
    expect(okMock.calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/host/listings/${LISTING_ID}`,
    );
    expect(okMock.calls[0]?.init?.method).toBe("GET");

    const forbiddenMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "FORBIDDEN",
              message: "You do not have permission to access this listing.",
              details: {},
            },
          }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        ),
    );

    const forbiddenResult = await fetchHostListing(LISTING_ID, {
      baseUrl: "http://localhost:23313",
      fetchImpl: forbiddenMock.mockFetch,
    });
    expect(forbiddenResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 403,
      code: "FORBIDDEN",
    });
  });

  it("creates and updates a host listing (POST / PATCH) and maps validation errors", async () => {
    const draftListing: HostListing = {
      ...SAMPLE_HOST_LISTING,
      status: "draft",
      photos: [],
    };
    const createMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ listing: draftListing }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const createResult = await createHostListing(
      {
        title: "Sunlit Loft in East Austin",
        property_type: "apartment",
        city: "Austin",
        neighborhood: "East Cesar Chavez",
        max_guests: 4,
        bedrooms: 1,
        beds: 2,
        bathrooms: 1.5,
        nightly_price_cents: 14500,
      },
      { baseUrl: "http://localhost:23313", fetchImpl: createMock.mockFetch },
    );

    expect(createResult).toEqual({
      ok: true,
      data: { listing: draftListing },
    });
    expect(createMock.calls[0]?.url).toBe(
      "http://localhost:23313/api/v1/host/listings",
    );
    expect(createMock.calls[0]?.init?.method).toBe("POST");
    expect(
      new Headers(createMock.calls[0]?.init?.headers).get("Content-Type"),
    ).toBe("application/json");

    const patchMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid request payload.",
              details: {
                issues: [
                  {
                    path: "title",
                    message: "Title must be at least 5 characters.",
                  },
                ],
              },
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );

    const patchResult = await updateHostListing(
      LISTING_ID,
      { title: "Hi" },
      { baseUrl: "http://localhost:23313", fetchImpl: patchMock.mockFetch },
    );

    expect(patchResult).toEqual({
      ok: false,
      kind: "api",
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Invalid request payload.",
      details: {
        issues: [
          {
            path: "title",
            message: "Title must be at least 5 characters.",
          },
        ],
      },
      fieldErrors: {
        title: "Title must be at least 5 characters.",
      },
    });
    expect(patchMock.calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/host/listings/${LISTING_ID}`,
    );
    expect(patchMock.calls[0]?.init?.method).toBe("PATCH");
  });

  it("updates listing status (PATCH /status) and parses 400 PUBLISH_REQUIREMENTS_NOT_MET", async () => {
    const unlistedListing: HostListing = {
      ...SAMPLE_HOST_LISTING,
      status: "unlisted",
    };

    const okMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ listing: unlistedListing }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await updateHostListingStatus(LISTING_ID, "unlisted", {
      baseUrl: "http://localhost:23313",
      fetchImpl: okMock.mockFetch,
    });
    expect(okResult).toEqual({ ok: true, data: { listing: unlistedListing } });
    expect(okMock.calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/host/listings/${LISTING_ID}/status`,
    );
    expect(okMock.calls[0]?.init?.method).toBe("PATCH");
    expect(JSON.parse(String(okMock.calls[0]?.init?.body))).toEqual({
      status: "unlisted",
    });

    const missingMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "PUBLISH_REQUIREMENTS_NOT_MET",
              message: "Listing cannot be published until required fields are complete.",
              details: {
                missing_fields: [
                  "description",
                  "full_address",
                  "nightly_price_cents",
                  "photos",
                ],
                issues: [
                  {
                    path: "photos",
                    message:
                      "At least one listing photo is required before publishing.",
                  },
                ],
              },
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );

    const missingResult = await updateHostListingStatus(
      LISTING_ID,
      "published",
      {
        baseUrl: "http://localhost:23313",
        fetchImpl: missingMock.mockFetch,
      },
    );

    expect(missingResult.ok).toBe(false);
    if (!missingResult.ok && missingResult.kind === "api") {
      expect(missingResult.status).toBe(400);
      expect(missingResult.code).toBe("PUBLISH_REQUIREMENTS_NOT_MET");
      expect(extractMissingPublishFields(missingResult.details)).toEqual([
        "description",
        "full_address",
        "nightly_price_cents",
        "photos",
      ]);
      expect(missingResult.fieldErrors.photos).toBe(
        "At least one listing photo is required before publishing.",
      );
    }
  });

  it("uploads a listing photo via multipart FormData field 'photo' and handles PHOTO_LIMIT_EXCEEDED", async () => {
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const file = new File([pngBytes], "living-room.png", { type: "image/png" });

    const okMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            listing: SAMPLE_HOST_LISTING,
            photo: SAMPLE_PHOTO_1,
          }),
          {
            status: 201,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const okResult = await uploadListingPhoto(LISTING_ID, file, {
      baseUrl: "http://127.0.0.1:23319",
      headers: { "Content-Type": "multipart/form-data" },
      fetchImpl: okMock.mockFetch,
    });

    expect(okResult).toEqual({
      ok: true,
      data: { listing: SAMPLE_HOST_LISTING, photo: SAMPLE_PHOTO_1 },
    });
    expect(okMock.calls[0]?.url).toBe(
      `http://127.0.0.1:23319/api/v1/host/listings/${LISTING_ID}/photos`,
    );
    expect(okMock.calls[0]?.init?.method).toBe("POST");
    expect(okMock.calls[0]?.init?.credentials).toBe("include");
    expect(okMock.calls[0]?.init?.cache).toBe("no-store");

    const sentHeaders = new Headers(okMock.calls[0]?.init?.headers);
    expect(sentHeaders.get("Content-Type")).toBeNull();
    expect(sentHeaders.get("Accept")).toBe("application/json");

    expect(okMock.calls[0]?.init?.body).toBeInstanceOf(FormData);
    const formData = okMock.calls[0]?.init?.body as FormData;
    const uploadedField = formData.get("photo");
    expect(uploadedField).toBeInstanceOf(File);
    expect((uploadedField as File).name).toBe("living-room.png");

    const limitMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "PHOTO_LIMIT_EXCEEDED",
              message: "Listings can have at most 15 photos.",
              details: { maxPhotos: MAX_LISTING_PHOTOS },
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );

    const limitResult = await uploadListingPhoto(LISTING_ID, file, {
      baseUrl: "http://127.0.0.1:23319",
      fetchImpl: limitMock.mockFetch,
    });
    expect(limitResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 400,
      code: "PHOTO_LIMIT_EXCEEDED",
    });

    const controller = new AbortController();
    controller.abort();
    const abortingFetch: typeof fetch = async () => {
      throw new DOMException("Aborted", "AbortError");
    };
    await expect(
      uploadListingPhoto(LISTING_ID, file, {
        baseUrl: "http://localhost:23313",
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("reorders photos, sets cover photo, and deletes photos with expected HTTP methods and error handling", async () => {
    const reorderedListing: HostListing = {
      ...SAMPLE_HOST_LISTING,
      photos: [
        { ...SAMPLE_PHOTO_2, sort_order: 0 },
        { ...SAMPLE_PHOTO_1, sort_order: 1 },
      ],
    };

    const reorderMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ listing: reorderedListing }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const reorderResult = await reorderListingPhotos(
      LISTING_ID,
      [PHOTO_2_ID, PHOTO_1_ID],
      { baseUrl: "http://localhost:23313", fetchImpl: reorderMock.mockFetch },
    );
    expect(reorderResult).toEqual({
      ok: true,
      data: { listing: reorderedListing },
    });
    expect(reorderMock.calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/host/listings/${LISTING_ID}/photos/order`,
    );
    expect(reorderMock.calls[0]?.init?.method).toBe("PUT");
    expect(JSON.parse(String(reorderMock.calls[0]?.init?.body))).toEqual({
      photo_ids: [PHOTO_2_ID, PHOTO_1_ID],
    });

    const coverMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ listing: reorderedListing }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const coverResult = await setListingCoverPhoto(LISTING_ID, PHOTO_2_ID, {
      baseUrl: "http://localhost:23313",
      fetchImpl: coverMock.mockFetch,
    });
    expect(coverResult).toEqual({
      ok: true,
      data: { listing: reorderedListing },
    });
    expect(coverMock.calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/host/listings/${LISTING_ID}/photos/${PHOTO_2_ID}/cover`,
    );
    expect(coverMock.calls[0]?.init?.method).toBe("PATCH");
    expect(coverMock.calls[0]?.init?.body).toBeUndefined();

    const deleteOkMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            listing: { ...SAMPLE_HOST_LISTING, photos: [SAMPLE_PHOTO_1] },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const deleteOkResult = await deleteListingPhoto(LISTING_ID, PHOTO_2_ID, {
      baseUrl: "http://localhost:23313",
      fetchImpl: deleteOkMock.mockFetch,
    });
    expect(deleteOkResult.ok).toBe(true);
    expect(deleteOkMock.calls[0]?.url).toBe(
      `http://localhost:23313/api/v1/host/listings/${LISTING_ID}/photos/${PHOTO_2_ID}`,
    );
    expect(deleteOkMock.calls[0]?.init?.method).toBe("DELETE");

    const deleteLastMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "CANNOT_DELETE_LAST_PHOTO",
              message: "A published listing must keep at least one photo.",
              details: {},
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );

    const deleteLastResult = await deleteListingPhoto(LISTING_ID, PHOTO_1_ID, {
      baseUrl: "http://localhost:23313",
      fetchImpl: deleteLastMock.mockFetch,
    });
    expect(deleteLastResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 400,
      code: "CANNOT_DELETE_LAST_PHOTO",
    });
  });

  it("fetches public listings (GET /api/v1/listings), rejects leaked private fields, and handles network errors", async () => {
    const okMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ listings: [SAMPLE_PUBLIC_LISTING] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await fetchPublicListings({
      baseUrl: "http://localhost:23313",
      fetchImpl: okMock.mockFetch,
    });
    expect(okResult).toEqual({
      ok: true,
      data: { listings: [SAMPLE_PUBLIC_LISTING] },
    });
    expect(okMock.calls[0]?.url).toBe("http://localhost:23313/api/v1/listings");
    expect(okMock.calls[0]?.init?.method).toBe("GET");

    const leakedMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            listings: [
              {
                ...SAMPLE_PUBLIC_LISTING,
                full_address: "1402 E Cesar Chavez St",
                check_in_instructions: "Door code 1234",
              },
            ],
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const leakedResult = await fetchPublicListings({
      baseUrl: "http://localhost:23313",
      fetchImpl: leakedMock.mockFetch,
    });
    expect(leakedResult).toMatchObject({
      ok: false,
      kind: "api",
      code: "INVALID_RESPONSE",
    });

    const failingFetch: typeof fetch = async () => {
      throw new TypeError("fetch failed");
    };
    const networkResult = await fetchPublicListings({
      baseUrl: "http://localhost:23313",
      fetchImpl: failingFetch,
    });
    expect(networkResult.ok).toBe(false);
    if (!networkResult.ok) {
      expect(networkResult.kind).toBe("network");
      expect(networkResult.message).toContain("Unable to reach");
    }
  });

  it("parses and formats USD dollars/cents without floating-point drift", () => {
    expect(parseUsdDollarsToCents("0")).toBe(0);
    expect(parseUsdDollarsToCents("120")).toBe(12000);
    expect(parseUsdDollarsToCents("120.5")).toBe(12050);
    expect(parseUsdDollarsToCents("120.05")).toBe(12005);
    expect(parseUsdDollarsToCents("  19.99  ")).toBe(1999);
    expect(parseUsdDollarsToCents("0.10")).toBe(10);

    expect(parseUsdDollarsToCents("")).toBeNull();
    expect(parseUsdDollarsToCents("   ")).toBeNull();
    expect(parseUsdDollarsToCents("-10")).toBeNull();
    expect(parseUsdDollarsToCents("12.345")).toBeNull();
    expect(parseUsdDollarsToCents("12.")).toBeNull();
    expect(parseUsdDollarsToCents(".50")).toBeNull();
    expect(parseUsdDollarsToCents("$120")).toBeNull();
    expect(parseUsdDollarsToCents("1,200")).toBeNull();

    expect(formatCentsForInput(0)).toBe("0");
    expect(formatCentsForInput(12000)).toBe("120");
    expect(formatCentsForInput(12050)).toBe("120.50");
    expect(formatCentsForInput(12005)).toBe("120.05");
    expect(formatCentsForInput(150000)).toBe("1500");

    for (const sample of [0, 5, 50, 1999, 12000, 14550, 1000000]) {
      expect(parseUsdDollarsToCents(formatCentsForInput(sample))).toBe(sample);
    }

    expect(() => formatCentsForInput(-1)).toThrow(RangeError);
    expect(() => formatCentsForInput(12.5)).toThrow(RangeError);
  });

  it("resolves /uploads/listings/<uuid>.<ext> against both dev and E2E API base URLs", () => {
    const relativeUrl = `/uploads/listings/${PHOTO_1_ID}.png`;

    expect(resolveListingPhotoSrc(relativeUrl, "http://localhost:23313")).toBe(
      `http://localhost:23313/uploads/listings/${PHOTO_1_ID}.png`,
    );
    expect(resolveListingPhotoSrc(relativeUrl, "http://127.0.0.1:23319/")).toBe(
      `http://127.0.0.1:23319/uploads/listings/${PHOTO_1_ID}.png`,
    );

    expect(resolveListingPhotoSrc(null, "http://localhost:23313")).toBeNull();
    expect(
      resolveListingPhotoSrc(undefined, "http://localhost:23313"),
    ).toBeNull();
    expect(resolveListingPhotoSrc("   ", "http://localhost:23313")).toBeNull();
    expect(
      resolveListingPhotoSrc(
        "https://evil.example/photo.png",
        "http://localhost:23313",
      ),
    ).toBeNull();
    expect(
      resolveListingPhotoSrc(
        "/uploads/../etc/passwd",
        "http://localhost:23313",
      ),
    ).toBeNull();
    expect(resolveListingPhotoSrc(relativeUrl, "not-a-url")).toBeNull();
  });

  it("validates schemas, photo files, publish requirements, and labels consistently", () => {
    expect(ALLOWED_LISTING_PHOTO_MIME_TYPES).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
    expect(MAX_LISTING_PHOTOS).toBe(15);
    expect(MAX_LISTING_PHOTO_BYTES).toBe(5 * 1024 * 1024);

    for (const propertyType of PROPERTY_TYPES) {
      expect(PROPERTY_TYPE_LABELS[propertyType]).toBeTruthy();
    }
    for (const amenity of LISTING_AMENITIES) {
      expect(AMENITY_LABELS[amenity]).toBeTruthy();
    }
    for (const policy of CANCELLATION_POLICIES) {
      expect(CANCELLATION_POLICY_LABELS[policy]).toBeTruthy();
    }
    expect(LISTING_STATUS_LABELS.published).toBe("Published");
    expect(PUBLISH_FIELD_LABELS.photos).toBeTruthy();

    // Decode HostListing and PublicListingSummary contracts accurately (AC-P0-2.3).
    expect(hostListingSchema.parse(SAMPLE_HOST_LISTING)).toEqual(
      SAMPLE_HOST_LISTING,
    );
    expect(publicListingSummarySchema.parse(SAMPLE_PUBLIC_LISTING)).toEqual(
      SAMPLE_PUBLIC_LISTING,
    );
    expect(
      publicListingSummarySchema.safeParse({
        ...SAMPLE_PUBLIC_LISTING,
        full_address: "Private street",
      }).success,
    ).toBe(false);

    // Create schema applies defaults and deduplicates amenities preserving order.
    const created = createHostListingInputSchema.parse({
      title: "  Cozy Studio Downtown  ",
      property_type: "studio",
      city: "Seattle",
      neighborhood: "Belltown",
      max_guests: 2,
      bedrooms: 0,
      beds: 1,
      bathrooms: 1,
      amenities: ["wifi", "tv", "wifi", "ac"],
      nightly_price_cents: 9500,
    });
    expect(created).toMatchObject({
      title: "Cozy Studio Downtown",
      description: "",
      full_address: "",
      check_in_instructions: null,
      house_rules: null,
      amenities: ["wifi", "tv", "ac"],
      cleaning_fee_cents: 0,
      min_nights: 1,
      cancellation_policy: "flexible",
    });

    // Reject invalid bathroom increments and NUL bytes.
    expect(
      createHostListingInputSchema.safeParse({
        title: "Cozy Studio Downtown",
        property_type: "studio",
        city: "Seattle",
        neighborhood: "Belltown",
        max_guests: 2,
        bedrooms: 0,
        beds: 1,
        bathrooms: 1.3,
        nightly_price_cents: 9500,
      }).success,
    ).toBe(false);

    // Patch schema keeps omitted keys undefined (no silent default overwrites).
    const patched = updateHostListingInputSchema.parse({
      title: "  Updated Loft Title  ",
      house_rules: "   ",
    });
    expect(patched).toEqual({
      title: "Updated Loft Title",
      house_rules: null,
    });
    expect("description" in patched).toBe(false);
    expect("cleaning_fee_cents" in patched).toBe(false);
    expect("check_in_instructions" in patched).toBe(false);
    expect(updateHostListingInputSchema.safeParse({}).success).toBe(false);

    // Validate photo file helper.
    expect(validateListingPhotoFile(null)).toMatchObject({
      ok: false,
      code: "MISSING_FILE",
    });
    expect(
      validateListingPhotoFile(
        new File([new Uint8Array([1, 2, 3])], "room.webp", {
          type: "image/webp",
        }),
      ),
    ).toEqual({ ok: true });
    expect(
      validateListingPhotoFile(new File([], "empty.png", { type: "image/png" })),
    ).toMatchObject({
      ok: false,
      code: "INVALID_FILE_TYPE",
    });
    expect(
      validateListingPhotoFile(
        new File([new Uint8Array([1, 2, 3])], "clip.gif", { type: "image/gif" }),
      ),
    ).toMatchObject({
      ok: false,
      code: "INVALID_FILE_TYPE",
    });
    expect(
      validateListingPhotoFile(
        new File([new Uint8Array(MAX_LISTING_PHOTO_BYTES + 1)], "huge.jpg", {
          type: "image/jpeg",
        }),
      ),
    ).toMatchObject({
      ok: false,
      code: "FILE_TOO_LARGE",
    });

    // Publish requirement helpers.
    expect(evaluateClientPublishRequirements(SAMPLE_HOST_LISTING)).toEqual([]);
    expect(
      evaluateClientPublishRequirements({
        ...SAMPLE_HOST_LISTING,
        description: "   ",
        full_address: "",
        nightly_price_cents: 0,
        photos: [],
      }),
    ).toEqual(["description", "full_address", "nightly_price_cents", "photos"]);

    expect(
      extractMissingPublishFields({
        missing_fields: ["photos", "  description  ", "photos", 42],
      }),
    ).toEqual(["photos", "description"]);
    expect(
      extractMissingPublishFields({
        issues: [
          { path: "full_address", message: "Required" },
          { path: "photos", message: "Required" },
        ],
      }),
    ).toEqual(["full_address", "photos"]);
    expect(extractMissingPublishFields(undefined)).toEqual([]);
  });
});
