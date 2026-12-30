import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  PUBLIC_LISTING_SORTS,
  QUOTE_REASON_CODES,
  SESSION_COOKIE_NAME,
  parseConfig,
} from "@mini-airbnb/core";
import {
  createDbPool,
  listings,
  pingDatabase,
  users,
  type ConfirmedDatesProvider,
} from "@mini-airbnb/db";
import { createApp } from "../src/app.js";
import type { AuthUser } from "../src/middleware/auth-guard.js";
import type {
  HostListingDto,
  ListingQuoteResponseDto,
  PublicListingDetailResponseDto,
  PublicListingSummaryDto,
} from "../src/routes/listings.js";

interface OpenApiSchemaObject {
  readonly required?: readonly string[];
  readonly properties?: Record<string, unknown>;
  readonly enum?: readonly string[];
}

interface OpenApiDoc {
  readonly paths: Record<string, Record<string, unknown>>;
  readonly components: {
    readonly schemas: {
      readonly ListingPhoto: OpenApiSchemaObject;
      readonly PublicListingSummary: OpenApiSchemaObject;
      readonly PublicListingsResponse: OpenApiSchemaObject;
      readonly PublicListingSort: OpenApiSchemaObject;
      readonly PublicListingHost: OpenApiSchemaObject;
      readonly PublicListingDetail: OpenApiSchemaObject;
      readonly PublicListingCalendarMonth: OpenApiSchemaObject;
      readonly PublicListingDetailResponse: OpenApiSchemaObject;
      readonly QuoteReasonCode: OpenApiSchemaObject;
      readonly QuoteValidationReason: OpenApiSchemaObject;
      readonly ListingQuote: OpenApiSchemaObject;
      readonly ListingQuoteResponse: OpenApiSchemaObject;
      readonly ErrorResponse: OpenApiSchemaObject;
      readonly ErrorDetail: OpenApiSchemaObject;
    };
  };
}

interface ErrorResponseBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details: Record<string, unknown>;
  };
}

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const VALID_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

const config = parseConfig();
const { pool, db } = createDbPool(config.testDatabaseUrl, { max: 4 });
const tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-airbnb-search-test-"));
const createdEmails: string[] = [];

// Unique token isolates search assertions when other test files share mini_airbnb_test in parallel.
const runTag = `srch${randomUUID().slice(0, 8)}`;

const SECRET_ADDRESS = `999 Hidden Alley ${runTag}, Penthouse 9Z`;
const SECRET_CHECK_IN = `Secret keypad code 9912# ${runTag}`;
const SECRET_BLOCK_REASON = `Private host renovation ${runTag}`;
const SECRET_HOST_PHONE = "+84 912 345 678";

function uniqueEmail(prefix: string): string {
  const email = `${prefix}-${randomUUID()}@example.com`;
  createdEmails.push(email.toLowerCase());
  return email;
}

function loadOpenApiContract(): OpenApiDoc {
  const contractPath = path.resolve(import.meta.dirname, "../../../../contracts/openapi.yaml");
  const raw = fs.readFileSync(contractPath, "utf8");
  return YAML.parse(raw) as OpenApiDoc;
}

function buildTestApp(
  options: {
    readonly now?: () => Date;
    readonly confirmedDatesProvider?: ConfirmedDatesProvider;
  } = {},
) {
  return createApp({
    db,
    pingDb: () => pingDatabase(db),
    mailerConfig: { host: config.smtpHost, port: config.smtpPort },
    corsOrigins: config.corsOrigins,
    webBaseUrl: config.webBaseUrl,
    uploadsDir: tempUploadsDir,
    cookieSecure: false,
    confirmedDatesProvider: options.confirmedDatesProvider,
    now: options.now,
  });
}

function extractCookiePair(setCookieHeader: string | null): string {
  expect(setCookieHeader).not.toBeNull();
  const firstSegment = (setCookieHeader ?? "").split(";")[0]?.trim() ?? "";
  expect(firstSegment.startsWith(`${SESSION_COOKIE_NAME}=`)).toBe(true);
  return firstSegment;
}

async function registerTestUser(
  app: ReturnType<typeof createApp>,
  prefix: string,
  fullName: string,
): Promise<{ readonly user: AuthUser; readonly token: string; readonly cookie: string }> {
  const response = await app.request("/api/v1/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: uniqueEmail(prefix),
      password: "Password123!",
      full_name: fullName,
    }),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { user: AuthUser; token: string };
  const cookie = extractCookiePair(response.headers.get("set-cookie"));
  return { user: body.user, token: body.token, cookie };
}

async function sendJson(
  app: ReturnType<typeof createApp>,
  method: "POST" | "PATCH" | "PUT",
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return app.request(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

async function uploadListingPhoto(
  app: ReturnType<typeof createApp>,
  listingId: string,
  bytes: Uint8Array<ArrayBuffer>,
  filename: string,
  mimeType: string,
  headers: Record<string, string>,
): Promise<HostListingDto> {
  const form = new FormData();
  form.append("photo", new File([bytes], filename, { type: mimeType }));
  const res = await app.request(`/api/v1/host/listings/${listingId}/photos`, {
    method: "POST",
    headers,
    body: form,
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { listing: HostListingDto };
  return body.listing;
}

async function createHostListing(
  app: ReturnType<typeof createApp>,
  headers: Record<string, string>,
  overrides: Record<string, unknown>,
  options: {
    readonly publish?: boolean;
    readonly unlistAfterPublish?: boolean;
    readonly photoCount?: number;
  } = {},
): Promise<HostListingDto> {
  const createRes = await sendJson(
    app,
    "POST",
    "/api/v1/host/listings",
    {
      title: `Default Stay ${runTag}`,
      description: "Clean and comfortable stay for travelers.",
      property_type: "apartment",
      city: `Hanoi ${runTag}`,
      neighborhood: "Hoan Kiem",
      full_address: SECRET_ADDRESS,
      check_in_instructions: SECRET_CHECK_IN,
      house_rules: "No smoking indoors.",
      max_guests: 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1.5,
      amenities: ["wifi", "kitchen"],
      nightly_price_cents: 10000,
      cleaning_fee_cents: 2000,
      min_nights: 1,
      cancellation_policy: "moderate",
      ...overrides,
    },
    headers,
  );
  expect(createRes.status).toBe(201);
  let listing = ((await createRes.json()) as { listing: HostListingDto }).listing;

  const photoCount = options.photoCount ?? 1;
  for (let i = 0; i < photoCount; i += 1) {
    listing = await uploadListingPhoto(
      app,
      listing.id,
      i % 2 === 0 ? VALID_PNG_BYTES : VALID_JPEG_BYTES,
      `photo-${i + 1}.${i % 2 === 0 ? "png" : "jpg"}`,
      i % 2 === 0 ? "image/png" : "image/jpeg",
      headers,
    );
  }

  if (options.publish) {
    const pubRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${listing.id}/status`,
      { status: "published" },
      headers,
    );
    expect(pubRes.status).toBe(200);
    listing = ((await pubRes.json()) as { listing: HostListingDto }).listing;
  }

  if (options.unlistAfterPublish) {
    const unlistRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${listing.id}/status`,
      { status: "unlisted" },
      headers,
    );
    expect(unlistRes.status).toBe(200);
    listing = ((await unlistRes.json()) as { listing: HostListingDto }).listing;
  }

  return listing;
}

describe("Public listing search, detail, and quote endpoints", () => {
  let host: { readonly user: AuthUser; readonly token: string; readonly cookie: string };
  let guest: { readonly user: AuthUser; readonly token: string; readonly cookie: string };
  let otherUser: { readonly user: AuthUser; readonly token: string; readonly cookie: string };

  let villaA: HostListingDto;
  let studioB: HostListingDto;
  let apartmentC: HostListingDto;
  let draftD: HostListingDto;
  let unlistedE: HostListingDto;
  let hostAvatarUrl: string;

  const fixedNow = new Date("2027-07-05T12:00:00.000Z");

  // Fake confirmed bookings: Studio B confirmed on 2027-07-10..11, Villa A confirmed on 2027-07-20.
  const confirmedDatesProvider: ConfirmedDatesProvider = (_db, query) => {
    const map: Record<string, string[]> = {
      [studioB.id]: ["2027-07-10", "2027-07-11"],
      [villaA.id]: ["2027-07-20"],
    };
    const dates = map[query.listingId] ?? [];
    return Promise.resolve(
      new Set(dates.filter((d) => d >= query.startDate && d <= query.endDate)),
    );
  };

  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    const setupApp = buildTestApp({ now: () => fixedNow });
    host = await registerTestUser(setupApp, "search-host", "Linh Tran");
    guest = await registerTestUser(setupApp, "search-guest", "Minh Nguyen");
    otherUser = await registerTestUser(setupApp, "search-other", "An Pham");

    const hostHeaders = { Authorization: `Bearer ${host.token}` };

    // Populate host phone + avatar so AC-P0-4.3 can verify avatar_url is exposed while phone/email stay hidden.
    const profilePatchRes = await sendJson(
      setupApp,
      "PATCH",
      "/api/v1/profile",
      { phone: SECRET_HOST_PHONE },
      hostHeaders,
    );
    expect(profilePatchRes.status).toBe(200);

    const avatarForm = new FormData();
    avatarForm.append("avatar", new File([VALID_PNG_BYTES], "host.png", { type: "image/png" }));
    const avatarRes = await setupApp.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: hostHeaders,
      body: avatarForm,
    });
    expect(avatarRes.status).toBe(200);
    const avatarBody = (await avatarRes.json()) as { user: { avatar_url: string } };
    hostAvatarUrl = avatarBody.user.avatar_url;

    // 1. Villa A (earliest created_at, highest price, highest rating, 2 photos reordered).
    villaA = await createHostListing(
      setupApp,
      hostHeaders,
      {
        title: `Oceanfront Villa 50%_Off ${runTag}`,
        property_type: "villa",
        city: `Da Nang ${runTag}`,
        neighborhood: "My Khe Beach",
        max_guests: 6,
        bedrooms: 3,
        beds: 4,
        bathrooms: 2.5,
        amenities: ["wifi", "kitchen", "pool", "parking"],
        nightly_price_cents: 18000,
        cleaning_fee_cents: 4000,
        min_nights: 2,
      },
      { publish: true, photoCount: 2 },
    );

    // Reorder Villa A's 2 photos so sort_order ordering is explicitly exercised.
    const [firstPhotoId, secondPhotoId] = villaA.photos.map((p) => p.id);
    const reorderRes = await sendJson(
      setupApp,
      "PUT",
      `/api/v1/host/listings/${villaA.id}/photos/order`,
      { photo_ids: [secondPhotoId, firstPhotoId] },
      hostHeaders,
    );
    expect(reorderRes.status).toBe(200);
    villaA = ((await reorderRes.json()) as { listing: HostListingDto }).listing;

    // Block 2027-07-10..11 on Villa A with a private host reason.
    const blockRes = await sendJson(
      setupApp,
      "POST",
      `/api/v1/host/listings/${villaA.id}/calendar/blocked-dates`,
      {
        start_date: "2027-07-10",
        end_date: "2027-07-11",
        reason: SECRET_BLOCK_REASON,
      },
      hostHeaders,
    );
    expect(blockRes.status).toBe(200);

    // 2. Studio B (middle created_at, lowest price, zero cleaning fee, null rating).
    studioB = await createHostListing(
      setupApp,
      hostHeaders,
      {
        title: `Cozy Lakefront Studio ${runTag}`,
        property_type: "studio",
        city: `Hanoi ${runTag}`,
        neighborhood: "Tay Ho",
        max_guests: 2,
        bedrooms: 0,
        beds: 1,
        bathrooms: 1,
        amenities: ["wifi", "workspace"],
        nightly_price_cents: 7500,
        cleaning_fee_cents: 0,
        min_nights: 1,
      },
      { publish: true, photoCount: 1 },
    );

    // 3. Apartment C (newest created_at, mid price, min_nights = 3, rating 4.60).
    apartmentC = await createHostListing(
      setupApp,
      hostHeaders,
      {
        title: `Sunlit Heritage Apartment ${runTag}`,
        property_type: "apartment",
        city: `Hanoi ${runTag}`,
        neighborhood: "Old Quarter",
        max_guests: 4,
        bedrooms: 2,
        beds: 2,
        bathrooms: 1.5,
        amenities: ["wifi", "kitchen", "ac", "washer"],
        nightly_price_cents: 12000,
        cleaning_fee_cents: 2500,
        min_nights: 3,
      },
      { publish: true, photoCount: 1 },
    );

    // 4. Draft D & Unlisted E — must never appear on public search, detail, or quote.
    draftD = await createHostListing(
      setupApp,
      hostHeaders,
      {
        title: `Hidden Draft Loft ${runTag}`,
        city: `Hanoi ${runTag}`,
        neighborhood: "Ba Dinh",
      },
      { publish: false, photoCount: 1 },
    );
    unlistedE = await createHostListing(
      setupApp,
      hostHeaders,
      {
        title: `Unlisted Garden Retreat ${runTag}`,
        city: `Hanoi ${runTag}`,
        neighborhood: "Ba Dinh",
      },
      { publish: true, unlistAfterPublish: true, photoCount: 1 },
    );

    // Set deterministic createdAt + avgRating/reviewCount directly in DB for sort verification.
    await db
      .update(listings)
      .set({
        createdAt: new Date("2027-01-01T10:00:00.000Z"),
        avgRating: "4.90",
        reviewCount: 14,
      })
      .where(eq(listings.id, villaA.id));
    await db
      .update(listings)
      .set({
        createdAt: new Date("2027-02-01T10:00:00.000Z"),
        avgRating: null,
        reviewCount: 0,
      })
      .where(eq(listings.id, studioB.id));
    await db
      .update(listings)
      .set({
        createdAt: new Date("2027-03-01T10:00:00.000Z"),
        avgRating: "4.60",
        reviewCount: 8,
      })
      .where(eq(listings.id, apartmentC.id));

    app = buildTestApp({
      now: () => fixedNow,
      confirmedDatesProvider,
    });
  });

  afterAll(async () => {
    try {
      if (createdEmails.length > 0) {
        await db.delete(users).where(inArray(users.email, createdEmails));
      }
    } finally {
      fs.rmSync(tempUploadsDir, { recursive: true, force: true });
      await pool.end();
    }
  });

  describe("AC-P0-4.1: Public search, filters, sorting & query validation", () => {
    it("returns only published stays ordered newest-first when called without query params", async () => {
      const res = await app.request("/api/v1/listings");
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");

      const body = (await res.json()) as { listings: PublicListingSummaryDto[] };
      const fixtureIds = new Set([villaA.id, studioB.id, apartmentC.id, draftD.id, unlistedE.id]);
      const matched = body.listings.filter((item) => fixtureIds.has(item.id));

      expect(matched.map((item) => item.id)).toEqual([apartmentC.id, studioB.id, villaA.id]);
      expect(body.listings.some((item) => item.id === draftD.id)).toBe(false);
      expect(body.listings.some((item) => item.id === unlistedE.id)).toBe(false);

      // Photos on Villa A preserve reordered sort_order ASC.
      const matchedVilla = matched.find((item) => item.id === villaA.id);
      expect(matchedVilla?.photos.map((p) => p.id)).toEqual(villaA.photos.map((p) => p.id));
      expect(matchedVilla?.photos.map((p) => p.sort_order)).toEqual([0, 1]);
    });

    it("matches q case-insensitively on city, neighborhood, and title while escaping % and _", async () => {
      const byCity = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(`da nang ${runTag.toUpperCase()}`)}`,
      );
      expect(byCity.status).toBe(200);
      const cityBody = (await byCity.json()) as { listings: PublicListingSummaryDto[] };
      expect(cityBody.listings.map((item) => item.id)).toEqual([villaA.id]);

      const byNeighborhood = await app.request(
        `/api/v1/listings?q=${encodeURIComponent("old quarter")}&min_price_cents=12000&max_price_cents=12000`,
      );
      expect(byNeighborhood.status).toBe(200);
      const hoodBody = (await byNeighborhood.json()) as { listings: PublicListingSummaryDto[] };
      expect(hoodBody.listings.some((item) => item.id === apartmentC.id)).toBe(true);
      expect(hoodBody.listings.some((item) => item.id === studioB.id)).toBe(false);

      const byTitle = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(`LAKEFRONT studio ${runTag}`)}`,
      );
      expect(byTitle.status).toBe(200);
      const titleBody = (await byTitle.json()) as { listings: PublicListingSummaryDto[] };
      expect(titleBody.listings.map((item) => item.id)).toEqual([studioB.id]);

      // Escaping % and _ must match literal "50%_Off" on Villa A only.
      const byWildcardLiteral = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(`50%_Off ${runTag}`)}`,
      );
      expect(byWildcardLiteral.status).toBe(200);
      const wildcardBody = (await byWildcardLiteral.json()) as {
        listings: PublicListingSummaryDto[];
      };
      expect(wildcardBody.listings.map((item) => item.id)).toEqual([villaA.id]);

      const pureWildcards = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(`%_${runTag}`)}`,
      );
      expect(pureWildcards.status).toBe(200);
      const pureWildcardBody = (await pureWildcards.json()) as {
        listings: PublicListingSummaryDto[];
      };
      expect(pureWildcardBody.listings).toEqual([]);
    });

    it("enforces half-open [check_in, check_out) availability against blocked_dates, confirmedDatesProvider, and min_nights", async () => {
      // [2027-07-10, 2027-07-12) = 2 nights: Villa A blocked, Studio B confirmed, Apartment C min_nights=3.
      const busyRes = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(runTag)}&check_in=2027-07-10&check_out=2027-07-12`,
      );
      expect(busyRes.status).toBe(200);
      const busyBody = (await busyRes.json()) as { listings: PublicListingSummaryDto[] };
      expect(busyBody.listings).toEqual([]);

      // [2027-07-12, 2027-07-14) = 2 nights: checkout boundary [10, 12) must allow check-in on 12 for both Villa A & Studio B.
      const boundaryRes = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(runTag)}&check_in=2027-07-12&check_out=2027-07-14`,
      );
      expect(boundaryRes.status).toBe(200);
      const boundaryBody = (await boundaryRes.json()) as { listings: PublicListingSummaryDto[] };
      expect(boundaryBody.listings.map((item) => item.id)).toEqual([studioB.id, villaA.id]);

      // [2027-07-12, 2027-07-15) = 3 nights: now satisfies Apartment C's min_nights=3 as well.
      const threeNightsRes = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(runTag)}&check_in=2027-07-12&check_out=2027-07-15`,
      );
      expect(threeNightsRes.status).toBe(200);
      const threeNightsBody = (await threeNightsRes.json()) as {
        listings: PublicListingSummaryDto[];
      };
      expect(threeNightsBody.listings.map((item) => item.id)).toEqual([
        apartmentC.id,
        studioB.id,
        villaA.id,
      ]);
    });

    it("filters by guests, price range, property_type, and amenities (comma-separated & repeated)", async () => {
      const guestsRes = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(runTag)}&guests=4`,
      );
      expect(guestsRes.status).toBe(200);
      expect(((await guestsRes.json()) as { listings: PublicListingSummaryDto[] }).listings.map((l) => l.id)).toEqual([
        apartmentC.id,
        villaA.id,
      ]);

      const priceRes = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(runTag)}&min_price_cents=10000&max_price_cents=15000`,
      );
      expect(priceRes.status).toBe(200);
      expect(((await priceRes.json()) as { listings: PublicListingSummaryDto[] }).listings.map((l) => l.id)).toEqual([
        apartmentC.id,
      ]);

      const typeRes = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(runTag)}&property_type=villa`,
      );
      expect(typeRes.status).toBe(200);
      expect(((await typeRes.json()) as { listings: PublicListingSummaryDto[] }).listings.map((l) => l.id)).toEqual([
        villaA.id,
      ]);

      const commaAmenitiesRes = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(runTag)}&amenities=wifi,kitchen`,
      );
      expect(commaAmenitiesRes.status).toBe(200);
      expect(
        ((await commaAmenitiesRes.json()) as { listings: PublicListingSummaryDto[] }).listings.map(
          (l) => l.id,
        ),
      ).toEqual([apartmentC.id, villaA.id]);

      const repeatedAmenitiesRes = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(runTag)}&amenities=wifi&amenities=kitchen&amenities=pool`,
      );
      expect(repeatedAmenitiesRes.status).toBe(200);
      expect(
        (
          (await repeatedAmenitiesRes.json()) as { listings: PublicListingSummaryDto[] }
        ).listings.map((l) => l.id),
      ).toEqual([villaA.id]);

      const combinedRes = await app.request(
        `/api/v1/listings?q=${encodeURIComponent(runTag)}&check_in=2027-07-12&check_out=2027-07-15&guests=4&min_price_cents=10000&max_price_cents=16000&property_type=apartment&amenities=wifi,washer`,
      );
      expect(combinedRes.status).toBe(200);
      expect(
        ((await combinedRes.json()) as { listings: PublicListingSummaryDto[] }).listings.map(
          (l) => l.id,
        ),
      ).toEqual([apartmentC.id]);
    });

    it("sorts matching stays by newest, price_asc, price_desc, and rating_desc (NULLS LAST)", async () => {
      const sortCases: ReadonlyArray<readonly [string, readonly string[]]> = [
        ["newest", [apartmentC.id, studioB.id, villaA.id]],
        ["price_asc", [studioB.id, apartmentC.id, villaA.id]],
        ["price_desc", [villaA.id, apartmentC.id, studioB.id]],
        ["rating_desc", [villaA.id, apartmentC.id, studioB.id]],
      ];

      for (const [sort, expectedIds] of sortCases) {
        const res = await app.request(
          `/api/v1/listings?q=${encodeURIComponent(runTag)}&sort=${sort}`,
        );
        expect(res.status).toBe(200);
        const body = (await res.json()) as { listings: PublicListingSummaryDto[] };
        expect(body.listings.map((item) => item.id)).toEqual(expectedIds);
      }
    });

    it("returns 400 VALIDATION_ERROR on invalid search query parameters", async () => {
      const badQueries = [
        "check_in=2027-07-10",
        "check_out=2027-07-12",
        "check_in=2027-07-12&check_out=2027-07-12",
        "check_in=2027-07-14&check_out=2027-07-12",
        "check_in=2027-01-01&check_out=2028-01-02",
        "min_price_cents=20000&max_price_cents=10000",
        "min_price_cents=999999999999",
        "guests=0",
        "guests=2.5",
        "guests=51",
        "amenities=unknown_perk",
        "sort=popular",
        "property_type=castle",
        "q=Hanoi%00drop",
      ];

      for (const qs of badQueries) {
        const res = await app.request(`/api/v1/listings?${qs}`);
        expect(res.status, `Expected 400 for query: ${qs}`).toBe(400);
        expect(res.headers.get("cache-control")).toBe("no-store");
        const body = (await res.json()) as ErrorResponseBody;
        expect(body.error.code).toBe("VALIDATION_ERROR");
        expect(Array.isArray(body.error.details.issues)).toBe(true);
      }

      // Empty optional query params are ignored so clean URL templates stay backward-compatible.
      const emptyParamsRes = await app.request(
        "/api/v1/listings?q=&check_in=&check_out=&guests=&min_price_cents=&max_price_cents=&property_type=&amenities=&sort=",
      );
      expect(emptyParamsRes.status).toBe(200);
      expect(emptyParamsRes.headers.get("cache-control")).toBe("no-store");
    });
  });

  describe("AC-P0-4.2: Stay quote calculation & constraint violations", () => {
    it("calculates integer cents quote accurately for cleaning_fee > 0 and cleaning_fee === 0", async () => {
      const withFeeRes = await app.request(
        `/api/v1/listings/${apartmentC.id}/quote?check_in=2027-07-12&check_out=2027-07-15&guests=3`,
      );
      expect(withFeeRes.status).toBe(200);
      expect(withFeeRes.headers.get("cache-control")).toBe("no-store");
      const withFeeBody = (await withFeeRes.json()) as ListingQuoteResponseDto;
      expect(withFeeBody.quote).toEqual({
        listing_id: apartmentC.id,
        check_in: "2027-07-12",
        check_out: "2027-07-15",
        guests: 3,
        nights: 3,
        nightly_price_cents: 12000,
        subtotal_cents: 36000,
        cleaning_fee_cents: 2500,
        total_price_cents: 38500,
        available: true,
        unavailable_dates: [],
        reasons: [],
      });

      const zeroFeeRes = await app.request(
        `/api/v1/listings/${studioB.id}/quote?check_in=2027-07-12&check_out=2027-07-14&guests=2`,
      );
      expect(zeroFeeRes.status).toBe(200);
      const zeroFeeBody = (await zeroFeeRes.json()) as ListingQuoteResponseDto;
      expect(zeroFeeBody.quote).toEqual({
        listing_id: studioB.id,
        check_in: "2027-07-12",
        check_out: "2027-07-14",
        guests: 2,
        nights: 2,
        nightly_price_cents: 7500,
        subtotal_cents: 15000,
        cleaning_fee_cents: 0,
        total_price_cents: 15000,
        available: true,
        unavailable_dates: [],
        reasons: [],
      });

      // Checkout on a blocked date (2027-07-10) is allowed under half-open [check_in, check_out).
      const boundaryRes = await app.request(
        `/api/v1/listings/${villaA.id}/quote?check_in=2027-07-08&check_out=2027-07-10&guests=4`,
      );
      expect(boundaryRes.status).toBe(200);
      const boundaryBody = (await boundaryRes.json()) as ListingQuoteResponseDto;
      expect(boundaryBody.quote.available).toBe(true);
      expect(boundaryBody.quote.unavailable_dates).toEqual([]);
      expect(boundaryBody.quote.total_price_cents).toBe(2 * 18000 + 4000);
    });

    it("reports DATES_UNAVAILABLE (blocked & confirmed), BELOW_MIN_NIGHTS, EXCEEDS_MAX_GUESTS, and combined violations", async () => {
      // Blocked dates on Villa A.
      const blockedRes = await app.request(
        `/api/v1/listings/${villaA.id}/quote?check_in=2027-07-09&check_out=2027-07-12&guests=2`,
      );
      expect(blockedRes.status).toBe(200);
      const blockedBody = (await blockedRes.json()) as ListingQuoteResponseDto;
      expect(blockedBody.quote.available).toBe(false);
      expect(blockedBody.quote.unavailable_dates).toEqual(["2027-07-10", "2027-07-11"]);
      expect(blockedBody.quote.reasons.map((r) => r.code)).toEqual(["DATES_UNAVAILABLE"]);

      // Confirmed dates via provider on Studio B.
      const confirmedRes = await app.request(
        `/api/v1/listings/${studioB.id}/quote?check_in=2027-07-10&check_out=2027-07-12&guests=1`,
      );
      expect(confirmedRes.status).toBe(200);
      const confirmedBody = (await confirmedRes.json()) as ListingQuoteResponseDto;
      expect(confirmedBody.quote.available).toBe(false);
      expect(confirmedBody.quote.unavailable_dates).toEqual(["2027-07-10", "2027-07-11"]);
      expect(confirmedBody.quote.reasons.map((r) => r.code)).toEqual(["DATES_UNAVAILABLE"]);

      // Below min_nights on Apartment C (min_nights = 3).
      const minNightsRes = await app.request(
        `/api/v1/listings/${apartmentC.id}/quote?check_in=2027-07-12&check_out=2027-07-14&guests=2`,
      );
      expect(minNightsRes.status).toBe(200);
      const minNightsBody = (await minNightsRes.json()) as ListingQuoteResponseDto;
      expect(minNightsBody.quote.available).toBe(false);
      expect(minNightsBody.quote.unavailable_dates).toEqual([]);
      expect(minNightsBody.quote.reasons.map((r) => r.code)).toEqual(["BELOW_MIN_NIGHTS"]);

      // Exceeds max_guests on Studio B (max_guests = 2).
      const guestsRes = await app.request(
        `/api/v1/listings/${studioB.id}/quote?check_in=2027-07-12&check_out=2027-07-14&guests=4`,
      );
      expect(guestsRes.status).toBe(200);
      const guestsBody = (await guestsRes.json()) as ListingQuoteResponseDto;
      expect(guestsBody.quote.available).toBe(false);
      expect(guestsBody.quote.reasons.map((r) => r.code)).toEqual(["EXCEEDS_MAX_GUESTS"]);

      // Combined: Villa A (min_nights=2, max_guests=6, blocked 2027-07-10) requested for 1 night & 8 guests.
      const combinedRes = await app.request(
        `/api/v1/listings/${villaA.id}/quote?check_in=2027-07-10&check_out=2027-07-11&guests=8`,
      );
      expect(combinedRes.status).toBe(200);
      const combinedBody = (await combinedRes.json()) as ListingQuoteResponseDto;
      expect(combinedBody.quote.available).toBe(false);
      expect(combinedBody.quote.nights).toBe(1);
      expect(combinedBody.quote.subtotal_cents).toBe(18000);
      expect(combinedBody.quote.total_price_cents).toBe(22000);
      expect(combinedBody.quote.unavailable_dates).toEqual(["2027-07-10"]);
      expect(combinedBody.quote.reasons.map((r) => r.code)).toEqual([
        "DATES_UNAVAILABLE",
        "BELOW_MIN_NIGHTS",
        "EXCEEDS_MAX_GUESTS",
      ]);
    });

    it("returns 400 on invalid quote params and 404 for draft, unlisted, or nonexistent stays", async () => {
      const badRequests = [
        `/api/v1/listings/not-a-uuid/quote?check_in=2027-07-12&check_out=2027-07-14&guests=2`,
        `/api/v1/listings/${villaA.id}/quote?check_in=2027-07-12&guests=2`,
        `/api/v1/listings/${villaA.id}/quote?check_in=2027-07-12&check_out=2027-07-12&guests=2`,
        `/api/v1/listings/${villaA.id}/quote?check_in=2027-07-14&check_out=2027-07-12&guests=2`,
        `/api/v1/listings/${villaA.id}/quote?check_in=2027-01-01&check_out=2028-01-02&guests=2`,
        `/api/v1/listings/${villaA.id}/quote?check_in=2027-07-12&check_out=2027-07-14&guests=0`,
        `/api/v1/listings/${villaA.id}/quote?check_in=2027-07-12&check_out=2027-07-14&guests=51`,
        `/api/v1/listings/${villaA.id}/quote?check_in=2027-07-12&check_out=2027-07-14`,
      ];

      for (const url of badRequests) {
        const res = await app.request(url);
        expect(res.status, `Expected 400 for ${url}`).toBe(400);
        expect(res.headers.get("cache-control")).toBe("no-store");
        const body = (await res.json()) as ErrorResponseBody;
        expect(body.error.code).toBe("VALIDATION_ERROR");
      }

      for (const id of [draftD.id, unlistedE.id, randomUUID()]) {
        const res = await app.request(
          `/api/v1/listings/${id}/quote?check_in=2027-07-12&check_out=2027-07-14&guests=2`,
        );
        expect(res.status).toBe(404);
        expect(res.headers.get("cache-control")).toBe("no-store");
        const body = (await res.json()) as ErrorResponseBody;
        expect(body.error.code).toBe("NOT_FOUND");
      }
    });
  });

  describe("AC-P0-4.3: Public listing detail, calendar merge & strict privacy", () => {
    it("hides full_address, check_in_instructions, host email/phone, and block reasons for unprivileged callers while unlocking address for the host on detail only", async () => {
      const unprivilegedCallers: ReadonlyArray<readonly [string, Record<string, string>]> = [
        ["anonymous", {}],
        ["signed-in guest (bearer)", { Authorization: `Bearer ${guest.token}` }],
        ["signed-in other user (cookie)", { Cookie: otherUser.cookie }],
      ];

      for (const [label, headers] of unprivilegedCallers) {
        // 1. Public list response.
        const listRes = await app.request(`/api/v1/listings?q=${encodeURIComponent(runTag)}`, {
          headers,
        });
        expect(listRes.status, `List failed for ${label}`).toBe(200);
        expect(listRes.headers.get("cache-control")).toBe("no-store");
        const listRaw = await listRes.text();
        expect(listRaw).not.toContain("full_address");
        expect(listRaw).not.toContain("check_in_instructions");
        expect(listRaw).not.toContain(SECRET_ADDRESS);
        expect(listRaw).not.toContain(SECRET_CHECK_IN);
        expect(listRaw).not.toContain(host.user.email);
        expect(listRaw).not.toContain(SECRET_HOST_PHONE);
        expect(listRaw).not.toContain(SECRET_BLOCK_REASON);

        // 2. Public detail response (with explicit month and default UTC month).
        const detailRes = await app.request(`/api/v1/listings/${villaA.id}?month=2027-07`, {
          headers,
        });
        expect(detailRes.status, `Detail failed for ${label}`).toBe(200);
        expect(detailRes.headers.get("cache-control")).toBe("no-store");
        const detailRaw = await detailRes.text();

        expect(detailRaw).not.toContain("full_address");
        expect(detailRaw).not.toContain("check_in_instructions");
        expect(detailRaw).not.toContain(SECRET_ADDRESS);
        expect(detailRaw).not.toContain(SECRET_CHECK_IN);
        expect(detailRaw).not.toContain(host.user.email);
        expect(detailRaw).not.toContain(SECRET_HOST_PHONE);
        expect(detailRaw).not.toContain(SECRET_BLOCK_REASON);

        const detailBody = JSON.parse(detailRaw) as PublicListingDetailResponseDto;
        expect(detailBody.listing.id).toBe(villaA.id);
        expect(detailBody.listing.host).toEqual({
          id: host.user.id,
          full_name: "Linh Tran",
          avatar_url: hostAvatarUrl,
        });
        expect(Object.keys(detailBody.listing.host).sort()).toEqual([
          "avatar_url",
          "full_name",
          "id",
        ]);
        expect(detailBody.listing.photos.map((p) => p.id)).toEqual(villaA.photos.map((p) => p.id));
        expect(detailBody.listing.photos.map((p) => p.sort_order)).toEqual([0, 1]);
        // Merges blocked_dates (2027-07-10, 2027-07-11) + confirmedDatesProvider (2027-07-20) sorted ascending.
        expect(detailBody.calendar).toEqual({
          month: "2027-07",
          unavailable_dates: ["2027-07-10", "2027-07-11", "2027-07-20"],
        });

        // 3. Public quote response also never exposes private address, instructions, host contact, or block reason.
        const quoteRes = await app.request(
          `/api/v1/listings/${villaA.id}/quote?check_in=2027-07-09&check_out=2027-07-12&guests=2`,
          { headers },
        );
        expect(quoteRes.status, `Quote failed for ${label}`).toBe(200);
        expect(quoteRes.headers.get("cache-control")).toBe("no-store");
        const quoteRaw = await quoteRes.text();
        expect(quoteRaw).not.toContain("full_address");
        expect(quoteRaw).not.toContain("check_in_instructions");
        expect(quoteRaw).not.toContain(SECRET_ADDRESS);
        expect(quoteRaw).not.toContain(SECRET_CHECK_IN);
        expect(quoteRaw).not.toContain(host.user.email);
        expect(quoteRaw).not.toContain(SECRET_HOST_PHONE);
        expect(quoteRaw).not.toContain(SECRET_BLOCK_REASON);
      }

      // Signed-in host still gets sanitized list & quote responses, while detail unlocks full_address & check_in_instructions.
      const hostHeaders = { Authorization: `Bearer ${host.token}` };
      const hostListRes = await app.request(`/api/v1/listings?q=${encodeURIComponent(runTag)}`, {
        headers: hostHeaders,
      });
      expect(hostListRes.status).toBe(200);
      const hostListRaw = await hostListRes.text();
      expect(hostListRaw).not.toContain("full_address");
      expect(hostListRaw).not.toContain("check_in_instructions");
      expect(hostListRaw).not.toContain(SECRET_ADDRESS);
      expect(hostListRaw).not.toContain(SECRET_CHECK_IN);
      expect(hostListRaw).not.toContain(host.user.email);
      expect(hostListRaw).not.toContain(SECRET_HOST_PHONE);
      expect(hostListRaw).not.toContain(SECRET_BLOCK_REASON);

      const hostQuoteRes = await app.request(
        `/api/v1/listings/${villaA.id}/quote?check_in=2027-07-09&check_out=2027-07-12&guests=2`,
        { headers: hostHeaders },
      );
      expect(hostQuoteRes.status).toBe(200);
      const hostQuoteRaw = await hostQuoteRes.text();
      expect(hostQuoteRaw).not.toContain("full_address");
      expect(hostQuoteRaw).not.toContain("check_in_instructions");
      expect(hostQuoteRaw).not.toContain(SECRET_ADDRESS);
      expect(hostQuoteRaw).not.toContain(SECRET_CHECK_IN);

      const hostDetailRes = await app.request(`/api/v1/listings/${villaA.id}?month=2027-07`, {
        headers: hostHeaders,
      });
      expect(hostDetailRes.status).toBe(200);
      expect(hostDetailRes.headers.get("cache-control")).toBe("no-store");
      const hostDetailRaw = await hostDetailRes.text();
      expect(hostDetailRaw).not.toContain(host.user.email);
      expect(hostDetailRaw).not.toContain(SECRET_HOST_PHONE);
      expect(hostDetailRaw).not.toContain(SECRET_BLOCK_REASON);
      const hostDetailBody = JSON.parse(hostDetailRaw) as PublicListingDetailResponseDto;
      expect(hostDetailBody.listing.full_address).toBe(SECRET_ADDRESS);
      expect(hostDetailBody.listing.check_in_instructions).toBe(SECRET_CHECK_IN);

      // Omitting month defaults to the injected UTC clock's current month (2027-07).
      const defaultMonthRes = await app.request(`/api/v1/listings/${villaA.id}`);
      expect(defaultMonthRes.status).toBe(200);
      const defaultMonthBody = (await defaultMonthRes.json()) as PublicListingDetailResponseDto;
      expect(defaultMonthBody.calendar.month).toBe("2027-07");
      expect(defaultMonthBody.calendar.unavailable_dates).toEqual([
        "2027-07-10",
        "2027-07-11",
        "2027-07-20",
      ]);
    });

    it("returns 404 for draft, unlisted, or nonexistent listings and 400 for invalid UUID or month", async () => {
      for (const id of [draftD.id, unlistedE.id, randomUUID()]) {
        const res = await app.request(`/api/v1/listings/${id}`);
        expect(res.status).toBe(404);
        expect(res.headers.get("cache-control")).toBe("no-store");
        const body = (await res.json()) as ErrorResponseBody;
        expect(body.error.code).toBe("NOT_FOUND");
      }

      const invalidDetailUrls = [
        "/api/v1/listings/not-a-uuid",
        `/api/v1/listings/${villaA.id}?month=2027-13`,
        `/api/v1/listings/${villaA.id}?month=2027-07-01`,
      ];
      for (const url of invalidDetailUrls) {
        const res = await app.request(url);
        expect(res.status, `Expected 400 for ${url}`).toBe(400);
        expect(res.headers.get("cache-control")).toBe("no-store");
        const body = (await res.json()) as ErrorResponseBody;
        expect(body.error.code).toBe("VALIDATION_ERROR");
      }
    });
  });

  describe("OpenAPI parity for public search, detail, and quote", () => {
    it("matches contracts/openapi.yaml paths, enums, and response object keys exactly", async () => {
      const contract = loadOpenApiContract();
      expect(contract.paths["/api/v1/listings"]).toBeDefined();
      expect(contract.paths["/api/v1/listings/{listingId}"]).toBeDefined();
      expect(contract.paths["/api/v1/listings/{listingId}/quote"]).toBeDefined();

      expect(contract.components.schemas.PublicListingSort.enum).toEqual([...PUBLIC_LISTING_SORTS]);
      expect(contract.components.schemas.QuoteReasonCode.enum).toEqual([...QUOTE_REASON_CODES]);

      const publicListingsRespKeys = [
        ...(contract.components.schemas.PublicListingsResponse.required ?? []),
      ].sort();
      const publicSummaryKeys = [
        ...(contract.components.schemas.PublicListingSummary.required ?? []),
      ].sort();
      const photoKeys = [...(contract.components.schemas.ListingPhoto.required ?? [])].sort();
      const detailRespKeys = [
        ...(contract.components.schemas.PublicListingDetailResponse.required ?? []),
      ].sort();
      const detailKeys = [
        ...(contract.components.schemas.PublicListingDetail.required ?? []),
      ].sort();
      const hostKeys = [...(contract.components.schemas.PublicListingHost.required ?? [])].sort();
      const calendarKeys = [
        ...(contract.components.schemas.PublicListingCalendarMonth.required ?? []),
      ].sort();
      const quoteRespKeys = [
        ...(contract.components.schemas.ListingQuoteResponse.required ?? []),
      ].sort();
      const quoteKeys = [...(contract.components.schemas.ListingQuote.required ?? [])].sort();
      const reasonKeys = [
        ...(contract.components.schemas.QuoteValidationReason.required ?? []),
      ].sort();
      const errorRespKeys = [...(contract.components.schemas.ErrorResponse.required ?? [])].sort();
      const allowedErrorDetailKeys = Object.keys(
        contract.components.schemas.ErrorDetail.properties ?? {},
      );

      // 1. GET /api/v1/listings
      const listRes = await app.request(`/api/v1/listings?q=${encodeURIComponent(runTag)}`);
      expect(listRes.status).toBe(200);
      const listBody = (await listRes.json()) as {
        listings: Array<Record<string, unknown> & { photos: Record<string, unknown>[] }>;
      };
      expect(Object.keys(listBody).sort()).toEqual(publicListingsRespKeys);
      expect(Object.keys(listBody.listings[0] ?? {}).sort()).toEqual(publicSummaryKeys);
      expect(Object.keys(listBody.listings[0]?.photos[0] ?? {}).sort()).toEqual(photoKeys);

      // 2. GET /api/v1/listings/:id
      const detailRes = await app.request(`/api/v1/listings/${villaA.id}?month=2027-07`);
      expect(detailRes.status).toBe(200);
      const detailBody = (await detailRes.json()) as {
        listing: Record<string, unknown> & {
          host: Record<string, unknown>;
          photos: Record<string, unknown>[];
        };
        calendar: Record<string, unknown>;
      };
      expect(Object.keys(detailBody).sort()).toEqual(detailRespKeys);
      expect(Object.keys(detailBody.listing).sort()).toEqual(detailKeys);
      expect("full_address" in detailBody.listing).toBe(false);
      expect("check_in_instructions" in detailBody.listing).toBe(false);
      expect(Object.keys(detailBody.listing.host).sort()).toEqual(hostKeys);
      expect(Object.keys(detailBody.listing.photos[0] ?? {}).sort()).toEqual(photoKeys);
      expect(Object.keys(detailBody.calendar).sort()).toEqual(calendarKeys);
      expect(detailKeys).not.toContain("full_address");
      expect(detailKeys).not.toContain("check_in_instructions");
      expect(hostKeys).not.toContain("email");
      expect(hostKeys).not.toContain("phone");

      // 3. GET /api/v1/listings/:id/quote (with reason object populated to check QuoteValidationReason keys)
      const quoteRes = await app.request(
        `/api/v1/listings/${villaA.id}/quote?check_in=2027-07-10&check_out=2027-07-11&guests=8`,
      );
      expect(quoteRes.status).toBe(200);
      const quoteBody = (await quoteRes.json()) as {
        quote: Record<string, unknown> & { reasons: Record<string, unknown>[] };
      };
      expect(Object.keys(quoteBody).sort()).toEqual(quoteRespKeys);
      expect(Object.keys(quoteBody.quote).sort()).toEqual(quoteKeys);
      expect(quoteBody.quote.reasons.length).toBeGreaterThan(0);
      expect(Object.keys(quoteBody.quote.reasons[0] ?? {}).sort()).toEqual(reasonKeys);

      // 4. ErrorResponse parity
      const errRes = await app.request(`/api/v1/listings/${villaA.id}?month=bad`);
      expect(errRes.status).toBe(400);
      const errBody = (await errRes.json()) as { error: Record<string, unknown> };
      expect(Object.keys(errBody).sort()).toEqual(errorRespKeys);
      for (const key of Object.keys(errBody.error)) {
        expect(allowedErrorDetailKeys).toContain(key);
      }
    });
  });
});
