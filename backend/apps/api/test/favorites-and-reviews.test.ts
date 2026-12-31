import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import YAML from "yaml";
import { SESSION_COOKIE_NAME, parseConfig } from "@mini-airbnb/core";
import { createDbPool, pingDatabase, users } from "@mini-airbnb/db";
import { createApp } from "../src/app.js";
import type {
  BookingRequestResponseDto,
  GuestTripsResponseDto,
} from "../src/routes/bookings.js";
import type {
  AddFavoriteResponseDto,
  FavoritesListResponseDto,
  RemoveFavoriteResponseDto,
} from "../src/routes/favorites.js";
import type { RunMaintenanceResponseDto } from "../src/routes/internal.js";
import type {
  HostListingDto,
  PublicListingDetailResponseDto,
  PublicListingSummaryDto,
} from "../src/routes/listings.js";
import type { NotificationsListResponseDto } from "../src/routes/notifications.js";
import type {
  CreateBookingReviewResponseDto,
  HostReviewsResponseDto,
  ReplyToReviewResponseDto,
} from "../src/routes/reviews.js";

interface OpenApiSchemaObject {
  readonly additionalProperties?: boolean;
  readonly required?: readonly string[];
  readonly properties?: Record<string, unknown>;
}

interface OpenApiParameterObject {
  readonly name: string;
  readonly in: string;
}

interface OpenApiOperationObject {
  readonly operationId?: string;
  readonly tags?: readonly string[];
  readonly parameters?: readonly OpenApiParameterObject[];
}

interface OpenApiDoc {
  readonly paths: Record<string, Record<string, OpenApiOperationObject>>;
  readonly components: {
    readonly schemas: {
      readonly ReviewAuthor: OpenApiSchemaObject;
      readonly ReviewItem: OpenApiSchemaObject;
      readonly HostReviewListingSummary: OpenApiSchemaObject;
      readonly HostReviewItem: OpenApiSchemaObject;
      readonly ListingRatingSummary: OpenApiSchemaObject;
      readonly CreateBookingReviewRequest: OpenApiSchemaObject;
      readonly CreateBookingReviewResponse: OpenApiSchemaObject;
      readonly ReplyToReviewRequest: OpenApiSchemaObject;
      readonly ReplyToReviewResponse: OpenApiSchemaObject;
      readonly HostReviewsResponse: OpenApiSchemaObject;
      readonly FavoriteItem: OpenApiSchemaObject;
      readonly FavoritesListResponse: OpenApiSchemaObject;
      readonly AddFavoriteResponse: OpenApiSchemaObject;
      readonly RemoveFavoriteResponse: OpenApiSchemaObject;
      readonly PublicListingSummary: OpenApiSchemaObject;
      readonly PublicListingDetail: OpenApiSchemaObject;
      readonly PublicListingDetailResponse: OpenApiSchemaObject;
      readonly GuestBookingSummary: OpenApiSchemaObject;
      readonly GuestBookingDetail: OpenApiSchemaObject;
    };
  };
}

interface ErrorResponseBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details: {
      readonly issues?: readonly { readonly path: string; readonly message: string }[];
    };
  };
}

interface PublicListingsSearchResponseBody {
  readonly listings: PublicListingSummaryDto[];
  readonly total: number;
}

interface MailpitAddress {
  readonly Name?: string;
  readonly Address: string;
}

interface MailpitMessageSummary {
  readonly ID: string;
  readonly To: readonly MailpitAddress[];
  readonly Subject: string;
}

interface MailpitMessagesResponse {
  readonly messages: readonly MailpitMessageSummary[];
}

interface MailpitMessageDetail {
  readonly ID: string;
  readonly Subject: string;
  readonly Text: string;
  readonly HTML: string;
  readonly To: readonly MailpitAddress[];
}

interface RegisteredAccount {
  readonly userId: string;
  readonly email: string;
  readonly fullName: string;
  readonly phone: string;
  readonly token: string;
  readonly cookie: string;
}

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

const FORBIDDEN_PRIVACY_KEYS = new Set([
  "full_address",
  "check_in_instructions",
  "email",
  "phone",
]);

const config = parseConfig();
const { pool, db } = createDbPool(config.testDatabaseUrl, { max: 8 });
const tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-airbnb-fav-rev-test-"));
const createdEmails: string[] = [];
const createdMailpitIds = new Set<string>();
let phoneCounter = 0;

const runTag = `fr${randomUUID().slice(0, 8)}`;
const SECRET_ADDRESS = `918 Alder Creek Way ${runTag}, Apt 4C`;
const SECRET_CHECK_IN = `Keypad code 7391# behind cedar planter ${runTag}`;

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

function buildTestApp(options: { readonly now?: () => Date } = {}) {
  return createApp({
    db,
    pingDb: () => pingDatabase(db),
    mailerConfig: { host: config.smtpHost, port: config.smtpPort },
    corsOrigins: config.corsOrigins,
    nodeEnv: "test",
    webBaseUrl: config.webBaseUrl,
    uploadsDir: tempUploadsDir,
    cookieSecure: false,
    now: options.now,
  });
}

function extractCookiePair(setCookieHeader: string | null): string {
  expect(setCookieHeader).not.toBeNull();
  const firstSegment = (setCookieHeader ?? "").split(";")[0]?.trim() ?? "";
  expect(firstSegment.startsWith(`${SESSION_COOKIE_NAME}=`)).toBe(true);
  return firstSegment;
}

async function sendJson(
  app: ReturnType<typeof createApp>,
  method: "POST" | "PATCH" | "PUT",
  url: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return app.request(url, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function registerAccount(
  app: ReturnType<typeof createApp>,
  prefix: string,
  fullName: string,
  phone = `+1-555-${String(2_000_000 + ++phoneCounter)}`,
): Promise<RegisteredAccount> {
  const email = uniqueEmail(prefix);
  const res = await sendJson(app, "POST", "/api/v1/auth/register", {
    email,
    password: "Password123!",
    full_name: fullName,
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { user: { id: string }; token: string };

  // Populate phone so privacy checks assert phone never leaks in favorites or reviews.
  const profileRes = await sendJson(
    app,
    "PATCH",
    "/api/v1/profile",
    { phone },
    { Authorization: `Bearer ${body.token}` },
  );
  expect(profileRes.status).toBe(200);

  return {
    userId: body.user.id,
    email,
    fullName,
    phone,
    token: body.token,
    cookie: extractCookiePair(res.headers.get("set-cookie")),
  };
}

async function createHostListing(
  app: ReturnType<typeof createApp>,
  hostToken: string,
  options: {
    readonly title: string;
    readonly city?: string;
    readonly status?: "draft" | "published" | "unlisted";
  },
): Promise<HostListingDto> {
  const createRes = await sendJson(
    app,
    "POST",
    "/api/v1/host/listings",
    {
      title: options.title,
      description: "Bright minimalist loft steps from the riverfront trail.",
      property_type: "apartment",
      city: options.city ?? `Seattle-${runTag}`,
      neighborhood: "Capitol Hill",
      full_address: SECRET_ADDRESS,
      check_in_instructions: SECRET_CHECK_IN,
      house_rules: "No smoking indoors. Quiet hours after 10 PM.",
      max_guests: 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1.5,
      amenities: ["wifi", "kitchen"],
      nightly_price_cents: 16_000,
      cleaning_fee_cents: 4_000,
      min_nights: 1,
      cancellation_policy: "flexible",
    },
    { Authorization: `Bearer ${hostToken}` },
  );
  expect(createRes.status).toBe(201);
  const created = ((await createRes.json()) as { listing: HostListingDto }).listing;

  const targetStatus = options.status ?? "published";
  if (targetStatus === "draft") {
    return created;
  }

  const form = new FormData();
  form.append("photo", new File([VALID_PNG_BYTES], "cover.png", { type: "image/png" }));
  const uploadRes = await app.request(`/api/v1/host/listings/${created.id}/photos`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hostToken}` },
    body: form,
  });
  expect(uploadRes.status).toBe(201);

  const publishRes = await sendJson(
    app,
    "PATCH",
    `/api/v1/host/listings/${created.id}/status`,
    { status: "published" },
    { Authorization: `Bearer ${hostToken}` },
  );
  expect(publishRes.status).toBe(200);
  const published = ((await publishRes.json()) as { listing: HostListingDto }).listing;

  if (targetStatus === "unlisted") {
    const unlistRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${created.id}/status`,
      { status: "unlisted" },
      { Authorization: `Bearer ${hostToken}` },
    );
    expect(unlistRes.status).toBe(200);
    return ((await unlistRes.json()) as { listing: HostListingDto }).listing;
  }

  return published;
}

async function createBooking(
  app: ReturnType<typeof createApp>,
  guestToken: string,
  listingId: string,
  checkIn: string,
  checkOut: string,
): Promise<BookingRequestResponseDto["booking"]> {
  const res = await sendJson(
    app,
    "POST",
    "/api/v1/bookings",
    {
      listing_id: listingId,
      check_in: checkIn,
      check_out: checkOut,
      guests_count: 2,
      guest_note: "Looking forward to our stay.",
    },
    { Authorization: `Bearer ${guestToken}` },
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as BookingRequestResponseDto).booking;
}

async function createCompletedBooking(
  app: ReturnType<typeof createApp>,
  hostToken: string,
  guestToken: string,
  listingId: string,
  checkIn: string,
  checkOut: string,
  maintenanceNowIso: string,
): Promise<BookingRequestResponseDto["booking"]> {
  const booking = await createBooking(app, guestToken, listingId, checkIn, checkOut);
  const confirmRes = await app.request(`/api/v1/host/bookings/${booking.id}/confirm`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hostToken}` },
  });
  expect(confirmRes.status).toBe(200);

  const maintRes = await sendJson(app, "POST", "/api/v1/internal/run-maintenance", {
    listing_id: listingId,
    now: maintenanceNowIso,
  });
  expect(maintRes.status).toBe(200);
  const maintBody = (await maintRes.json()) as RunMaintenanceResponseDto;
  expect(maintBody.completed_count).toBeGreaterThanOrEqual(1);

  return booking;
}

function collectObjectKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectObjectKeys(item, keys);
    }
  } else if (value !== null && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      keys.add(key);
      collectObjectKeys(nested, keys);
    }
  }
  return keys;
}

function assertPrivacySafePayload(payload: unknown, secretValues: readonly string[]): void {
  const keys = collectObjectKeys(payload);
  for (const forbiddenKey of FORBIDDEN_PRIVACY_KEYS) {
    expect(keys.has(forbiddenKey)).toBe(false);
  }
  const serialized = JSON.stringify(payload);
  for (const secret of secretValues) {
    expect(serialized).not.toContain(secret);
  }
}

async function listMailpitMessagesFor(recipientEmail: string): Promise<MailpitMessageSummary[]> {
  const target = recipientEmail.toLowerCase();
  const listRes = await fetch(`${config.mailpitApiUrl}/api/v1/messages?limit=500`);
  expect(listRes.ok).toBe(true);
  const listBody = (await listRes.json()) as MailpitMessagesResponse;
  return listBody.messages.filter((msg) =>
    msg.To.some((addr) => addr.Address.toLowerCase() === target),
  );
}

async function waitForMailpitMessages(
  recipientEmail: string,
  expectedCount: number,
  timeoutMs = 3_000,
): Promise<MailpitMessageDetail[]> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const matches = await listMailpitMessagesFor(recipientEmail);
    if (matches.length >= expectedCount) {
      const details: MailpitMessageDetail[] = [];
      for (const match of matches) {
        createdMailpitIds.add(match.ID);
        const detailRes = await fetch(`${config.mailpitApiUrl}/api/v1/message/${match.ID}`);
        expect(detailRes.ok).toBe(true);
        details.push((await detailRes.json()) as MailpitMessageDetail);
      }
      return details;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(`Timed out waiting for ${expectedCount} Mailpit messages to ${recipientEmail}`);
}

afterAll(async () => {
  if (createdEmails.length > 0) {
    await db.delete(users).where(inArray(users.email, createdEmails));
  }
  try {
    const emailSet = new Set(createdEmails);
    const listRes = await fetch(`${config.mailpitApiUrl}/api/v1/messages?limit=500`);
    if (listRes.ok) {
      const listBody = (await listRes.json()) as MailpitMessagesResponse;
      for (const msg of listBody.messages) {
        if (msg.To.some((addr) => emailSet.has(addr.Address.toLowerCase()))) {
          createdMailpitIds.add(msg.ID);
        }
      }
    }
    if (createdMailpitIds.size > 0) {
      await fetch(`${config.mailpitApiUrl}/api/v1/messages`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: Array.from(createdMailpitIds) }),
      });
    }
  } catch {
    // Best-effort Mailpit cleanup in tests.
  }
  fs.rmSync(tempUploadsDir, { recursive: true, force: true });
  await pool.end();
});

describe("Favorites & Post-Stay Reviews (/api/v1/favorites*, /api/v1/reviews*, /api/v1/host/reviews)", () => {
  it("AC-P0-8.1: enforces auth/no-store, idempotent PUT/DELETE favorites, is_favorited projection, and hides unlisted stays", async () => {
    let clock = new Date("2028-01-10T10:00:00.000Z");
    const app = buildTestApp({ now: () => clock });
    const city = `FavCity-${runTag}`;

    const host = await registerAccount(app, "p12-fav-host", "Hannah Host");
    const guestA = await registerAccount(app, "p12-fav-guest-a", "Avery Guest");
    const guestB = await registerAccount(app, "p12-fav-guest-b", "Blake Guest");

    const publishedA = await createHostListing(app, host.token, {
      title: `Cedar Loft ${runTag}`,
      city,
      status: "published",
    });
    const publishedB = await createHostListing(app, host.token, {
      title: `Harbor Suite ${runTag}`,
      city,
      status: "published",
    });
    const draftListing = await createHostListing(app, host.token, {
      title: `Draft Cabin ${runTag}`,
      city,
      status: "draft",
    });
    const unlistedListing = await createHostListing(app, host.token, {
      title: `Unlisted Villa ${runTag}`,
      city,
      status: "unlisted",
    });

    // 1. All 3 favorites endpoints reject unauthenticated requests with 401 + no-store.
    const unauthResponses = await Promise.all([
      app.request("/api/v1/favorites"),
      app.request(`/api/v1/favorites/${publishedA.id}`, { method: "PUT" }),
      app.request(`/api/v1/favorites/${publishedA.id}`, { method: "DELETE" }),
    ]);
    for (const res of unauthResponses) {
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");
    }

    // 2. Malformed UUIDs -> 400 VALIDATION_ERROR; draft / unlisted / missing UUID -> 404 NOT_FOUND.
    for (const method of ["PUT", "DELETE"] as const) {
      const badIdRes = await app.request("/api/v1/favorites/not-a-uuid", {
        method,
        headers: { Authorization: `Bearer ${guestA.token}` },
      });
      expect(badIdRes.status).toBe(400);
      expect(badIdRes.headers.get("cache-control")).toBe("no-store");
      expect(((await badIdRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
    }

    for (const unavailableId of [draftListing.id, unlistedListing.id, randomUUID()]) {
      const notFoundRes = await app.request(`/api/v1/favorites/${unavailableId}`, {
        method: "PUT",
        headers: { Cookie: guestA.cookie },
      });
      expect(notFoundRes.status).toBe(404);
      expect(notFoundRes.headers.get("cache-control")).toBe("no-store");
      expect(((await notFoundRes.json()) as ErrorResponseBody).error.code).toBe("NOT_FOUND");
    }

    // 3. PUT published listing -> 200 { favorite, is_favorited: true }; second PUT at later clock is idempotent.
    const addFirstRes = await app.request(`/api/v1/favorites/${publishedA.id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${guestA.token}` },
    });
    expect(addFirstRes.status).toBe(200);
    expect(addFirstRes.headers.get("cache-control")).toBe("no-store");
    const addFirstBody = (await addFirstRes.json()) as AddFavoriteResponseDto;
    expect(addFirstBody.is_favorited).toBe(true);
    expect(addFirstBody.favorite.listing.id).toBe(publishedA.id);
    expect(addFirstBody.favorite.listing.is_favorited).toBe(true);
    expect(addFirstBody.favorite.favorited_at).toBe("2028-01-10T10:00:00.000Z");

    clock = new Date("2028-01-10T10:15:00.000Z");
    const addRepeatRes = await app.request(`/api/v1/favorites/${publishedA.id}`, {
      method: "PUT",
      headers: { Cookie: guestA.cookie },
    });
    expect(addRepeatRes.status).toBe(200);
    expect(addRepeatRes.headers.get("cache-control")).toBe("no-store");
    const addRepeatBody = (await addRepeatRes.json()) as AddFavoriteResponseDto;
    expect(addRepeatBody.is_favorited).toBe(true);
    // Original favorited_at must remain unchanged due to ON CONFLICT DO NOTHING.
    expect(addRepeatBody.favorite.favorited_at).toBe("2028-01-10T10:00:00.000Z");

    // Save a second listing later so GET /api/v1/favorites verifies newest-first ordering.
    clock = new Date("2028-01-10T10:30:00.000Z");
    const addSecondRes = await app.request(`/api/v1/favorites/${publishedB.id}`, {
      method: "PUT",
      headers: { Cookie: guestA.cookie },
    });
    expect(addSecondRes.status).toBe(200);

    const guestAAuthVariants: readonly Record<string, string>[] = [
      { Authorization: `Bearer ${guestA.token}` },
      { Cookie: guestA.cookie },
    ];
    for (const authHeaders of guestAAuthVariants) {
      const listRes = await app.request("/api/v1/favorites", { headers: authHeaders });
      expect(listRes.status).toBe(200);
      expect(listRes.headers.get("cache-control")).toBe("no-store");
      const listBody = (await listRes.json()) as FavoritesListResponseDto;
      expect(listBody.favorites.map((item) => item.listing.id)).toEqual([
        publishedB.id,
        publishedA.id,
      ]);
      expect(listBody.favorites.every((item) => item.listing.is_favorited)).toBe(true);
    }

    // 4. GET /api/v1/listings & GET /api/v1/listings/:id project is_favorited per caller.
    for (const authHeaders of guestAAuthVariants) {
      const searchA = (await (
        await app.request(`/api/v1/listings?q=${encodeURIComponent(city)}`, {
          headers: authHeaders,
        })
      ).json()) as PublicListingsSearchResponseBody;
      expect(searchA.listings).toHaveLength(2);
      expect(searchA.listings.every((item) => item.is_favorited)).toBe(true);

      const detailA = (await (
        await app.request(`/api/v1/listings/${publishedA.id}`, { headers: authHeaders })
      ).json()) as PublicListingDetailResponseDto;
      expect(detailA.listing.is_favorited).toBe(true);
    }

    const searchGuestB = (await (
      await app.request(`/api/v1/listings?q=${encodeURIComponent(city)}`, {
        headers: { Authorization: `Bearer ${guestB.token}` },
      })
    ).json()) as PublicListingsSearchResponseBody;
    expect(searchGuestB.listings.every((item) => item.is_favorited === false)).toBe(true);

    const detailGuestB = (await (
      await app.request(`/api/v1/listings/${publishedA.id}`, {
        headers: { Authorization: `Bearer ${guestB.token}` },
      })
    ).json()) as PublicListingDetailResponseDto;
    expect(detailGuestB.listing.is_favorited).toBe(false);

    const searchAnon = (await (
      await app.request(`/api/v1/listings?q=${encodeURIComponent(city)}`)
    ).json()) as PublicListingsSearchResponseBody;
    expect(searchAnon.listings.every((item) => item.is_favorited === false)).toBe(true);

    const detailAnon = (await (
      await app.request(`/api/v1/listings/${publishedA.id}`)
    ).json()) as PublicListingDetailResponseDto;
    expect(detailAnon.listing.is_favorited).toBe(false);

    // 5. When Host switches a saved listing to unlisted, it disappears from GET /api/v1/favorites.
    const unlistBRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${publishedB.id}/status`,
      { status: "unlisted" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(unlistBRes.status).toBe(200);

    const listAfterUnlist = (await (
      await app.request("/api/v1/favorites", {
        headers: { Authorization: `Bearer ${guestA.token}` },
      })
    ).json()) as FavoritesListResponseDto;
    expect(listAfterUnlist.favorites.map((item) => item.listing.id)).toEqual([publishedA.id]);

    // 6. DELETE /api/v1/favorites/:id removes cleanly, is idempotent, and immediately flips is_favorited to false.
    const deleteFirstRes = await app.request(`/api/v1/favorites/${publishedA.id}`, {
      method: "DELETE",
      headers: { Cookie: guestA.cookie },
    });
    expect(deleteFirstRes.status).toBe(200);
    expect(deleteFirstRes.headers.get("cache-control")).toBe("no-store");
    expect((await deleteFirstRes.json()) as RemoveFavoriteResponseDto).toEqual({
      listing_id: publishedA.id,
      is_favorited: false,
    });

    const deleteRepeatRes = await app.request(`/api/v1/favorites/${publishedA.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${guestA.token}` },
    });
    expect(deleteRepeatRes.status).toBe(200);
    expect(deleteRepeatRes.headers.get("cache-control")).toBe("no-store");
    expect((await deleteRepeatRes.json()) as RemoveFavoriteResponseDto).toEqual({
      listing_id: publishedA.id,
      is_favorited: false,
    });

    const listAfterDelete = (await (
      await app.request("/api/v1/favorites", {
        headers: { Authorization: `Bearer ${guestA.token}` },
      })
    ).json()) as FavoritesListResponseDto;
    expect(listAfterDelete.favorites).toEqual([]);

    const searchAfterDelete = (await (
      await app.request(`/api/v1/listings?q=${encodeURIComponent(city)}`, {
        headers: { Authorization: `Bearer ${guestA.token}` },
      })
    ).json()) as PublicListingsSearchResponseBody;
    expect(searchAfterDelete.listings).toHaveLength(1);
    expect(searchAfterDelete.listings[0]?.is_favorited).toBe(false);

    const detailAfterDelete = (await (
      await app.request(`/api/v1/listings/${publishedA.id}`, {
        headers: { Authorization: `Bearer ${guestA.token}` },
      })
    ).json()) as PublicListingDetailResponseDto;
    expect(detailAfterDelete.listing.is_favorited).toBe(false);
  });

  it("AC-P0-8.2: enforces completed-only reviews, 400/401/403/404/409 guards, and atomic concurrency uniqueness", async () => {
    let clock = new Date("2028-02-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => clock });

    const host = await registerAccount(app, "p12-rev-host", "Nora Host");
    const guest = await registerAccount(app, "p12-rev-guest", "Owen Guest");
    const otherGuest = await registerAccount(app, "p12-rev-other", "Maya Outsider");
    const listing = await createHostListing(app, host.token, {
      title: `Guard Suite ${runTag}`,
      city: `GuardCity-${runTag}`,
    });

    // 1. Unauthenticated -> 401 + no-store; bad UUID -> 400; missing booking -> 404.
    const unauthRes = await sendJson(app, "POST", `/api/v1/bookings/${randomUUID()}/review`, {
      rating: 5,
      comment: "Spotless loft with sunny morning light.",
    });
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get("cache-control")).toBe("no-store");
    expect(((await unauthRes.json()) as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");

    const badIdRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings/not-a-uuid/review",
      { rating: 5, comment: "Spotless loft with sunny morning light." },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(badIdRes.status).toBe(400);
    expect(badIdRes.headers.get("cache-control")).toBe("no-store");
    expect(((await badIdRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    const missingRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${randomUUID()}/review`,
      { rating: 5, comment: "Spotless loft with sunny morning light." },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(missingRes.status).toBe(404);
    expect(missingRes.headers.get("cache-control")).toBe("no-store");
    expect(((await missingRes.json()) as ErrorResponseBody).error.code).toBe("NOT_FOUND");

    // 2. Create bookings covering every non-completed status: pending, confirmed, declined, cancelled_by_guest, expired.
    const pendingBooking = await createBooking(app, guest.token, listing.id, "2028-03-01", "2028-03-03");

    const confirmedBooking = await createBooking(app, guest.token, listing.id, "2028-03-05", "2028-03-07");
    expect(
      (
        await app.request(`/api/v1/host/bookings/${confirmedBooking.id}/confirm`, {
          method: "POST",
          headers: { Authorization: `Bearer ${host.token}` },
        })
      ).status,
    ).toBe(200);

    const declinedBooking = await createBooking(app, guest.token, listing.id, "2028-03-09", "2028-03-11");
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/host/bookings/${declinedBooking.id}/decline`,
          { host_decline_reason: "Unavailable on those dates." },
          { Authorization: `Bearer ${host.token}` },
        )
      ).status,
    ).toBe(200);

    const cancelledBooking = await createBooking(app, guest.token, listing.id, "2028-03-13", "2028-03-15");
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/bookings/${cancelledBooking.id}/cancel`,
          { cancel_reason: "Plans changed." },
          { Authorization: `Bearer ${guest.token}` },
        )
      ).status,
    ).toBe(200);

    const expiredBooking = await createBooking(app, guest.token, listing.id, "2028-03-17", "2028-03-19");
    // Expire pendingBooking & expiredBooking by advancing past +24h while keeping confirmedBooking before check-out.
    const expireMaintRes = await sendJson(app, "POST", "/api/v1/internal/run-maintenance", {
      listing_id: listing.id,
      now: "2028-02-03T12:00:00.000Z",
    });
    expect(expireMaintRes.status).toBe(200);
    expect(((await expireMaintRes.json()) as RunMaintenanceResponseDto).expired_count).toBe(2);

    // Create a fresh pending booking after maintenance so pending status is also verified.
    clock = new Date("2028-02-04T10:00:00.000Z");
    const freshPendingBooking = await createBooking(
      app,
      guest.token,
      listing.id,
      "2028-03-21",
      "2028-03-23",
    );

    const hostCancelledBooking = await createBooking(
      app,
      guest.token,
      listing.id,
      "2028-03-25",
      "2028-03-27",
    );
    expect(
      (
        await app.request(`/api/v1/host/bookings/${hostCancelledBooking.id}/confirm`, {
          method: "POST",
          headers: { Authorization: `Bearer ${host.token}` },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/host/bookings/${hostCancelledBooking.id}/cancel`,
          { cancel_reason: "Emergency plumbing maintenance." },
          { Authorization: `Bearer ${host.token}` },
        )
      ).status,
    ).toBe(200);

    const nonCompletedBookings = [
      { label: "pending", id: freshPendingBooking.id },
      { label: "confirmed", id: confirmedBooking.id },
      { label: "declined", id: declinedBooking.id },
      { label: "cancelled_by_guest", id: cancelledBooking.id },
      { label: "cancelled_by_host", id: hostCancelledBooking.id },
      { label: "expired", id: expiredBooking.id },
      { label: "expired_first", id: pendingBooking.id },
    ];
    for (const candidate of nonCompletedBookings) {
      const res = await sendJson(
        app,
        "POST",
        `/api/v1/bookings/${candidate.id}/review`,
        {
          rating: 5,
          comment: `Attempting to review ${candidate.label} booking.`,
        },
        { Authorization: `Bearer ${guest.token}` },
      );
      expect(res.status).toBe(409);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("BOOKING_NOT_COMPLETED");
    }

    // 3. Create 2 completed bookings for ownership, validation, duplicate, and concurrency checks.
    const completedBooking1 = await createCompletedBooking(
      app,
      host.token,
      guest.token,
      listing.id,
      "2028-02-10",
      "2028-02-12",
      "2028-02-13T00:05:00.000Z",
    );
    const completedBooking2 = await createCompletedBooking(
      app,
      host.token,
      guest.token,
      listing.id,
      "2028-02-14",
      "2028-02-16",
      "2028-02-17T00:05:00.000Z",
    );

    // Ownership check runs before parseBody: even malformed payloads from non-guest (another guest or Host) return 403.
    for (const nonGuestToken of [otherGuest.token, host.token]) {
      const forbiddenRes = await sendJson(
        app,
        "POST",
        `/api/v1/bookings/${completedBooking1.id}/review`,
        { rating: 0, comment: "bad" },
        { Authorization: `Bearer ${nonGuestToken}` },
      );
      expect(forbiddenRes.status).toBe(403);
      expect(forbiddenRes.headers.get("cache-control")).toBe("no-store");
      expect(((await forbiddenRes.json()) as ErrorResponseBody).error.code).toBe("FORBIDDEN");
    }

    // 4. Validation errors on the guest's completed booking -> 400 VALIDATION_ERROR.
    const invalidBodies: readonly unknown[] = [
      { rating: 0, comment: "Valid length comment for rating zero." },
      { rating: 6, comment: "Valid length comment for rating six." },
      { rating: 4.5, comment: "Valid length comment for decimal rating." },
      { rating: 5, comment: "Too short" },
      { rating: 5, comment: "😀".repeat(9) },
      { rating: 5, comment: "               " },
      { rating: 5, comment: "a".repeat(1501) },
      { rating: 5, comment: "Great stay!\u0000 Very clean and cozy." },
      { rating: 5, comment: "Extra key should fail strict schema.", extra: true },
      "{ malformed json",
    ];
    for (const invalidBody of invalidBodies) {
      const invalidRes = await sendJson(
        app,
        "POST",
        `/api/v1/bookings/${completedBooking1.id}/review`,
        invalidBody,
        { Authorization: `Bearer ${guest.token}` },
      );
      expect(invalidRes.status).toBe(400);
      expect(invalidRes.headers.get("cache-control")).toBe("no-store");
      expect(((await invalidRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
    }

    // 5. Valid creation (via Cookie auth) -> 201, and sequential duplicate -> 409 REVIEW_ALREADY_EXISTS.
    clock = new Date("2028-02-13T09:00:00.000Z");
    const createRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${completedBooking1.id}/review`,
      {
        rating: 5,
        comment: "  Spotless apartment with warm lighting and super smooth check-in.  ",
      },
      { Cookie: guest.cookie },
    );
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get("cache-control")).toBe("no-store");
    const createBody = (await createRes.json()) as CreateBookingReviewResponseDto;
    expect(createBody.review).toMatchObject({
      booking_id: completedBooking1.id,
      listing_id: listing.id,
      guest_id: guest.userId,
      rating: 5,
      comment: "Spotless apartment with warm lighting and super smooth check-in.",
      host_reply: null,
      host_replied_at: null,
      guest: {
        id: guest.userId,
        full_name: guest.fullName,
      },
    });
    expect(createBody.listing_rating).toEqual({
      listing_id: listing.id,
      avg_rating: 5,
      review_count: 1,
    });

    const dupRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${completedBooking1.id}/review`,
      {
        rating: 4,
        comment: "Trying to submit a second review for the same stay.",
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(dupRes.status).toBe(409);
    expect(dupRes.headers.get("cache-control")).toBe("no-store");
    expect(((await dupRes.json()) as ErrorResponseBody).error.code).toBe("REVIEW_ALREADY_EXISTS");

    // 6. Concurrency: two parallel POST /bookings/:id/review calls yield exactly one 201 and one 409.
    clock = new Date("2028-02-17T09:00:00.000Z");
    const [raceResA, raceResB] = await Promise.all([
      sendJson(
        app,
        "POST",
        `/api/v1/bookings/${completedBooking2.id}/review`,
        { rating: 4, comment: "Concurrent review attempt A with great views." },
        { Authorization: `Bearer ${guest.token}` },
      ),
      sendJson(
        app,
        "POST",
        `/api/v1/bookings/${completedBooking2.id}/review`,
        { rating: 3, comment: "Concurrent review attempt B with great views." },
        { Authorization: `Bearer ${guest.token}` },
      ),
    ]);

    const sortedStatuses = [raceResA.status, raceResB.status].sort((a, b) => a - b);
    expect(sortedStatuses).toEqual([201, 409]);

    const winnerRes = raceResA.status === 201 ? raceResA : raceResB;
    const loserRes = raceResA.status === 409 ? raceResA : raceResB;
    const winnerBody = (await winnerRes.json()) as CreateBookingReviewResponseDto;
    expect(((await loserRes.json()) as ErrorResponseBody).error.code).toBe("REVIEW_ALREADY_EXISTS");

    const expectedAvgAfterRace = Number(((5 + winnerBody.review.rating) / 2).toFixed(2));
    expect(winnerBody.listing_rating).toEqual({
      listing_id: listing.id,
      avg_rating: expectedAvgAfterRace,
      review_count: 2,
    });

    const detailAfterRace = (await (
      await app.request(`/api/v1/listings/${listing.id}`)
    ).json()) as PublicListingDetailResponseDto;
    expect(detailAfterRace.listing.avg_rating).toBe(expectedAvgAfterRace);
    expect(detailAfterRace.listing.review_count).toBe(2);
    expect(detailAfterRace.reviews).toHaveLength(2);
  });

  it("AC-P0-8.3 & AC-P0-7.2: recalculates avg_rating/review_count atomically, sorts rating_desc, updates trips/booking detail, and dispatches new_review notification + Mailpit email", async () => {
    let clock = new Date("2028-04-01T08:00:00.000Z");
    const app = buildTestApp({ now: () => clock });
    const city = `RatingCity-${runTag}`;

    const host = await registerAccount(app, "p12-agg-host", "Clara Host");
    const guest1 = await registerAccount(app, "p12-agg-guest-1", "Ethan Guest");
    const guest2 = await registerAccount(app, "p12-agg-guest-2", "Sofia Guest");
    const guest3 = await registerAccount(app, "p12-agg-guest-3", "Lucas Guest");
    const guestUnreviewed = await registerAccount(app, "p12-agg-guest-4", "Milo Guest");

    const listingTop = await createHostListing(app, host.token, {
      title: `Summit Loft ${runTag}`,
      city,
    });
    const listingMid = await createHostListing(app, host.token, {
      title: `Meadow Studio ${runTag}`,
      city,
    });
    const listingUnrated = await createHostListing(app, host.token, {
      title: `Quiet Cottage ${runTag}`,
      city,
    });

    const booking1 = await createCompletedBooking(
      app,
      host.token,
      guest1.token,
      listingTop.id,
      "2028-04-05",
      "2028-04-07",
      "2028-04-08T00:05:00.000Z",
    );
    const booking2 = await createCompletedBooking(
      app,
      host.token,
      guest2.token,
      listingTop.id,
      "2028-04-09",
      "2028-04-11",
      "2028-04-12T00:05:00.000Z",
    );
    const booking3 = await createCompletedBooking(
      app,
      host.token,
      guest3.token,
      listingMid.id,
      "2028-04-05",
      "2028-04-07",
      "2028-04-08T00:05:00.000Z",
    );
    const bookingUnreviewed = await createCompletedBooking(
      app,
      host.token,
      guestUnreviewed.token,
      listingUnrated.id,
      "2028-04-05",
      "2028-04-07",
      "2028-04-08T00:05:00.000Z",
    );

    // Guest 1 leaves 5 stars on listingTop -> avg_rating = 5, review_count = 1.
    clock = new Date("2028-04-08T10:00:00.000Z");
    const review1Res = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${booking1.id}/review`,
      {
        rating: 5,
        comment: "Unbeatable skyline view and immaculate kitchen setup.",
      },
      { Authorization: `Bearer ${guest1.token}` },
    );
    expect(review1Res.status).toBe(201);
    const review1Body = (await review1Res.json()) as CreateBookingReviewResponseDto;
    expect(review1Body.listing_rating).toEqual({
      listing_id: listingTop.id,
      avg_rating: 5,
      review_count: 1,
    });

    // Guest 2 leaves 4 stars on listingTop -> avg_rating = 4.5, review_count = 2.
    clock = new Date("2028-04-12T10:00:00.000Z");
    const review2Res = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${booking2.id}/review`,
      {
        rating: 4,
        comment: "Very comfortable beds and peaceful street at night.",
      },
      { Authorization: `Bearer ${guest2.token}` },
    );
    expect(review2Res.status).toBe(201);
    const review2Body = (await review2Res.json()) as CreateBookingReviewResponseDto;
    expect(review2Body.listing_rating).toEqual({
      listing_id: listingTop.id,
      avg_rating: 4.5,
      review_count: 2,
    });

    // Guest 3 leaves 3 stars on listingMid -> avg_rating = 3, review_count = 1.
    clock = new Date("2028-04-12T11:00:00.000Z");
    const review3Res = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${booking3.id}/review`,
      {
        rating: 3,
        comment: "Good central location though street noise was noticeable.",
      },
      { Authorization: `Bearer ${guest3.token}` },
    );
    expect(review3Res.status).toBe(201);
    const review3Body = (await review3Res.json()) as CreateBookingReviewResponseDto;
    expect(review3Body.listing_rating).toEqual({
      listing_id: listingMid.id,
      avg_rating: 3,
      review_count: 1,
    });

    // 1. Listing detail shows updated rating summary and newest-first reviews.
    const topDetail = (await (
      await app.request(`/api/v1/listings/${listingTop.id}`)
    ).json()) as PublicListingDetailResponseDto;
    expect(topDetail.listing.avg_rating).toBe(4.5);
    expect(topDetail.listing.review_count).toBe(2);
    expect(topDetail.reviews.map((r) => r.id)).toEqual([
      review2Body.review.id,
      review1Body.review.id,
    ]);

    // 2. GET /api/v1/listings?sort=rating_desc places 4.5 ahead of 3.0 ahead of null.
    const sortedSearch = (await (
      await app.request(
        `/api/v1/listings?q=${encodeURIComponent(city)}&sort=rating_desc`,
      )
    ).json()) as PublicListingsSearchResponseBody;
    expect(sortedSearch.listings.map((l) => l.id)).toEqual([
      listingTop.id,
      listingMid.id,
      listingUnrated.id,
    ]);
    expect(sortedSearch.listings.map((l) => l.avg_rating)).toEqual([4.5, 3, null]);
    expect(sortedSearch.listings.map((l) => l.review_count)).toEqual([2, 1, 0]);

    // 3. Trips summary reflects has_review and booking detail embeds review or null.
    const guest1Trips = (await (
      await app.request("/api/v1/bookings/trips", {
        headers: { Authorization: `Bearer ${guest1.token}` },
      })
    ).json()) as GuestTripsResponseDto;
    expect(guest1Trips.trips.find((t) => t.id === booking1.id)?.has_review).toBe(true);

    const guest1BookingDetail = (await (
      await app.request(`/api/v1/bookings/${booking1.id}`, {
        headers: { Authorization: `Bearer ${guest1.token}` },
      })
    ).json()) as BookingRequestResponseDto;
    expect(guest1BookingDetail.booking.has_review).toBe(true);
    expect(guest1BookingDetail.booking.review).toEqual(review1Body.review);

    const guest4Trips = (await (
      await app.request("/api/v1/bookings/trips", {
        headers: { Authorization: `Bearer ${guestUnreviewed.token}` },
      })
    ).json()) as GuestTripsResponseDto;
    expect(guest4Trips.trips.find((t) => t.id === bookingUnreviewed.id)?.has_review).toBe(false);

    const guest4BookingDetail = (await (
      await app.request(`/api/v1/bookings/${bookingUnreviewed.id}`, {
        headers: { Authorization: `Bearer ${guestUnreviewed.token}` },
      })
    ).json()) as BookingRequestResponseDto;
    expect(guest4BookingDetail.booking.has_review).toBe(false);
    expect(guest4BookingDetail.booking.review).toBeNull();

    // 4. Host received 3 unread new_review notifications (in addition to 4 booking_requested notifications).
    const hostNotifs = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    const reviewNotifs = hostNotifs.notifications.filter((n) => n.type === "new_review");
    expect(reviewNotifs).toHaveLength(3);
    expect(reviewNotifs.map((n) => n.reference_id)).toEqual([
      listingMid.id,
      listingTop.id,
      listingTop.id,
    ]);
    for (const notif of reviewNotifs) {
      expect(notif).toMatchObject({
        user_id: host.userId,
        type: "new_review",
        reference_type: "listing",
        target_role: "host",
        read_at: null,
      });
    }

    // 5. Verify Mailpit received all 4 booking_requested + 3 new_review = 7 emails to host.email.
    const hostEmails = await waitForMailpitMessages(host.email, 7);
    const reviewEmails = hostEmails.filter((msg) => msg.Subject.toLowerCase().includes("review"));
    expect(reviewEmails).toHaveLength(3);

    const expectedEmailChecks = [
      {
        guestName: guest1.fullName,
        rating: "5",
        listingTitle: listingTop.title,
        comment: "Unbeatable skyline view and immaculate kitchen setup.",
      },
      {
        guestName: guest2.fullName,
        rating: "4",
        listingTitle: listingTop.title,
        comment: "Very comfortable beds and peaceful street at night.",
      },
      {
        guestName: guest3.fullName,
        rating: "3",
        listingTitle: listingMid.title,
        comment: "Good central location though street noise was noticeable.",
      },
    ];
    for (const check of expectedEmailChecks) {
      const match = reviewEmails.find(
        (m) =>
          m.Subject.includes(check.listingTitle) &&
          m.Subject.includes(check.rating) &&
          m.Text.includes(check.guestName) &&
          m.Text.includes(check.comment),
      );
      expect(match).toBeDefined();
      // Review emails must never leak private listing or user contact secrets.
      const combined = `${match?.Subject ?? ""}\n${match?.Text ?? ""}\n${match?.HTML ?? ""}`;
      for (const secret of [
        SECRET_ADDRESS,
        SECRET_CHECK_IN,
        guest1.email,
        guest2.email,
        guest3.email,
        guest1.phone,
        guest2.phone,
        guest3.phone,
        host.phone,
      ]) {
        expect(combined).not.toContain(secret);
      }
    }
  });

  it("AC-P0-8.3: supports one-time Host public replies, 400/401/403/404/409 guards, concurrency reply guard, and scoped GET /api/v1/host/reviews", async () => {
    let clock = new Date("2028-05-01T08:00:00.000Z");
    const app = buildTestApp({ now: () => clock });

    const hostA = await registerAccount(app, "p12-rep-host-a", "Elena Host");
    const hostB = await registerAccount(app, "p12-rep-host-b", "Victor Host");
    const guest = await registerAccount(app, "p12-rep-guest", "Julian Guest");

    const hostAListing1 = await createHostListing(app, hostA.token, {
      title: `Oak Terrace ${runTag}`,
      city: `ReplyCity-${runTag}`,
    });
    const hostAListing2 = await createHostListing(app, hostA.token, {
      title: `Pine Studio ${runTag}`,
      city: `ReplyCity-${runTag}`,
    });
    const hostBListing = await createHostListing(app, hostB.token, {
      title: `Birch Flat ${runTag}`,
      city: `ReplyCity-${runTag}`,
    });

    // 1. Unauthenticated requests -> 401 + no-store.
    const unauthReply = await sendJson(app, "POST", `/api/v1/reviews/${randomUUID()}/reply`, {
      host_reply: "Thank you for staying with us!",
    });
    expect(unauthReply.status).toBe(401);
    expect(unauthReply.headers.get("cache-control")).toBe("no-store");
    expect(((await unauthReply.json()) as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");

    const unauthHostReviews = await app.request("/api/v1/host/reviews");
    expect(unauthHostReviews.status).toBe(401);
    expect(unauthHostReviews.headers.get("cache-control")).toBe("no-store");
    expect(((await unauthHostReviews.json()) as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");

    // 2. Malformed & missing reviewId -> 400 / 404.
    const badReviewIdRes = await sendJson(
      app,
      "POST",
      "/api/v1/reviews/not-a-uuid/reply",
      { host_reply: "Thank you!" },
      { Authorization: `Bearer ${hostA.token}` },
    );
    expect(badReviewIdRes.status).toBe(400);
    expect(badReviewIdRes.headers.get("cache-control")).toBe("no-store");
    expect(((await badReviewIdRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    const missingReviewRes = await sendJson(
      app,
      "POST",
      `/api/v1/reviews/${randomUUID()}/reply`,
      { host_reply: "Thank you!" },
      { Authorization: `Bearer ${hostA.token}` },
    );
    expect(missingReviewRes.status).toBe(404);
    expect(missingReviewRes.headers.get("cache-control")).toBe("no-store");
    expect(((await missingReviewRes.json()) as ErrorResponseBody).error.code).toBe("NOT_FOUND");

    // 3. Create 3 reviews across hostAListing1, hostAListing2, and hostBListing.
    const bookingA1 = await createCompletedBooking(
      app,
      hostA.token,
      guest.token,
      hostAListing1.id,
      "2028-05-05",
      "2028-05-07",
      "2028-05-08T00:05:00.000Z",
    );
    const bookingA2 = await createCompletedBooking(
      app,
      hostA.token,
      guest.token,
      hostAListing2.id,
      "2028-05-09",
      "2028-05-11",
      "2028-05-12T00:05:00.000Z",
    );
    const bookingB = await createCompletedBooking(
      app,
      hostB.token,
      guest.token,
      hostBListing.id,
      "2028-05-13",
      "2028-05-15",
      "2028-05-16T00:05:00.000Z",
    );

    clock = new Date("2028-05-08T10:00:00.000Z");
    const reviewA1 = (
      (await (
        await sendJson(
          app,
          "POST",
          `/api/v1/bookings/${bookingA1.id}/review`,
          { rating: 5, comment: "Loved the morning light on Oak Terrace." },
          { Authorization: `Bearer ${guest.token}` },
        )
      ).json()) as CreateBookingReviewResponseDto
    ).review;

    clock = new Date("2028-05-12T10:00:00.000Z");
    const reviewA2 = (
      (await (
        await sendJson(
          app,
          "POST",
          `/api/v1/bookings/${bookingA2.id}/review`,
          { rating: 4, comment: "Cozy studio and super responsive host." },
          { Authorization: `Bearer ${guest.token}` },
        )
      ).json()) as CreateBookingReviewResponseDto
    ).review;

    clock = new Date("2028-05-16T10:00:00.000Z");
    const reviewB = (
      (await (
        await sendJson(
          app,
          "POST",
          `/api/v1/bookings/${bookingB.id}/review`,
          { rating: 5, comment: "Birch Flat was spotless and quiet." },
          { Authorization: `Bearer ${guest.token}` },
        )
      ).json()) as CreateBookingReviewResponseDto
    ).review;

    // 4. Non-host (review author Guest and another Host B) cannot reply -> 403 FORBIDDEN even with invalid body.
    for (const unauthorizedToken of [guest.token, hostB.token]) {
      const forbiddenRes = await sendJson(
        app,
        "POST",
        `/api/v1/reviews/${reviewA1.id}/reply`,
        { host_reply: "" },
        { Authorization: `Bearer ${unauthorizedToken}` },
      );
      expect(forbiddenRes.status).toBe(403);
      expect(forbiddenRes.headers.get("cache-control")).toBe("no-store");
      expect(((await forbiddenRes.json()) as ErrorResponseBody).error.code).toBe("FORBIDDEN");
    }

    // 5. Validation errors on host reply -> 400 VALIDATION_ERROR.
    const invalidReplies: readonly unknown[] = [
      { host_reply: "" },
      { host_reply: "    " },
      { host_reply: "x".repeat(1001) },
      { host_reply: "Thank you\u0000 so much!" },
      { host_reply: "Extra field rejected.", extra: true },
      "{ malformed json",
    ];
    for (const invalidReply of invalidReplies) {
      const invalidRes = await sendJson(
        app,
        "POST",
        `/api/v1/reviews/${reviewA1.id}/reply`,
        invalidReply,
        { Authorization: `Bearer ${hostA.token}` },
      );
      expect(invalidRes.status).toBe(400);
      expect(invalidRes.headers.get("cache-control")).toBe("no-store");
      expect(((await invalidRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
    }

    // 6. Host A posts public reply on reviewA1 -> 200; visible on listing detail, booking detail, and host reviews.
    clock = new Date("2028-05-08T15:30:00.000Z");
    const replyRes = await sendJson(
      app,
      "POST",
      `/api/v1/reviews/${reviewA1.id}/reply`,
      { host_reply: "  Thank you Julian! We would love to welcome you back anytime.  " },
      { Authorization: `Bearer ${hostA.token}` },
    );
    expect(replyRes.status).toBe(200);
    expect(replyRes.headers.get("cache-control")).toBe("no-store");
    const replyBody = (await replyRes.json()) as ReplyToReviewResponseDto;
    expect(replyBody.review.id).toBe(reviewA1.id);
    expect(replyBody.review.host_reply).toBe(
      "Thank you Julian! We would love to welcome you back anytime.",
    );
    expect(replyBody.review.host_replied_at).toBe("2028-05-08T15:30:00.000Z");

    // Duplicate reply -> 409 HOST_REPLY_ALREADY_EXISTS.
    const dupReplyRes = await sendJson(
      app,
      "POST",
      `/api/v1/reviews/${reviewA1.id}/reply`,
      { host_reply: "Trying to overwrite the original host reply." },
      { Cookie: hostA.cookie },
    );
    expect(dupReplyRes.status).toBe(409);
    expect(dupReplyRes.headers.get("cache-control")).toBe("no-store");
    expect(((await dupReplyRes.json()) as ErrorResponseBody).error.code).toBe(
      "HOST_REPLY_ALREADY_EXISTS",
    );

    // Concurrent replies on reviewA2 via Cookie/Bearer yield exactly one 200 and one 409.
    clock = new Date("2028-05-12T15:30:00.000Z");
    const [raceReply1, raceReply2] = await Promise.all([
      sendJson(
        app,
        "POST",
        `/api/v1/reviews/${reviewA2.id}/reply`,
        { host_reply: "Reply race winner candidate A." },
        { Cookie: hostA.cookie },
      ),
      sendJson(
        app,
        "POST",
        `/api/v1/reviews/${reviewA2.id}/reply`,
        { host_reply: "Reply race winner candidate B." },
        { Authorization: `Bearer ${hostA.token}` },
      ),
    ]);
    expect([raceReply1.status, raceReply2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const replyLoser = raceReply1.status === 409 ? raceReply1 : raceReply2;
    expect(((await replyLoser.json()) as ErrorResponseBody).error.code).toBe(
      "HOST_REPLY_ALREADY_EXISTS",
    );

    // Reply is visible immediately on GET /api/v1/listings/:id and GET /api/v1/bookings/:id.
    const listingDetailA1 = (await (
      await app.request(`/api/v1/listings/${hostAListing1.id}`)
    ).json()) as PublicListingDetailResponseDto;
    expect(listingDetailA1.reviews[0]?.host_reply).toBe(
      "Thank you Julian! We would love to welcome you back anytime.",
    );
    expect(listingDetailA1.reviews[0]?.host_replied_at).toBe("2028-05-08T15:30:00.000Z");

    const bookingDetailA1 = (await (
      await app.request(`/api/v1/bookings/${bookingA1.id}`, {
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as BookingRequestResponseDto;
    expect(bookingDetailA1.booking.review?.host_reply).toBe(
      "Thank you Julian! We would love to welcome you back anytime.",
    );
    expect(bookingDetailA1.booking.review?.host_replied_at).toBe("2028-05-08T15:30:00.000Z");

    // 7. GET /api/v1/host/reviews scoping, ordering, optional listing_id filter, and 400 validation.
    const hostAReviewsRes = await app.request("/api/v1/host/reviews", {
      headers: { Cookie: hostA.cookie },
    });
    expect(hostAReviewsRes.status).toBe(200);
    expect(hostAReviewsRes.headers.get("cache-control")).toBe("no-store");
    const hostAReviews = (await hostAReviewsRes.json()) as HostReviewsResponseDto;
    expect(hostAReviews.reviews.map((r) => r.id)).toEqual([reviewA2.id, reviewA1.id]);
    expect(hostAReviews.reviews[1]?.host_reply).toBe(
      "Thank you Julian! We would love to welcome you back anytime.",
    );

    const hostAFiltered = (await (
      await app.request(`/api/v1/host/reviews?listing_id=${hostAListing1.id}`, {
        headers: { Authorization: `Bearer ${hostA.token}` },
      })
    ).json()) as HostReviewsResponseDto;
    expect(hostAFiltered.reviews.map((r) => r.id)).toEqual([reviewA1.id]);
    expect(hostAFiltered.reviews[0]?.listing.id).toBe(hostAListing1.id);

    // Filtering by another host's listing returns an empty list (never leaks cross-host reviews).
    const hostACrossFilter = (await (
      await app.request(`/api/v1/host/reviews?listing_id=${hostBListing.id}`, {
        headers: { Authorization: `Bearer ${hostA.token}` },
      })
    ).json()) as HostReviewsResponseDto;
    expect(hostACrossFilter.reviews).toEqual([]);

    const hostBReviews = (await (
      await app.request("/api/v1/host/reviews", {
        headers: { Authorization: `Bearer ${hostB.token}` },
      })
    ).json()) as HostReviewsResponseDto;
    expect(hostBReviews.reviews.map((r) => r.id)).toEqual([reviewB.id]);

    const guestHostReviews = (await (
      await app.request("/api/v1/host/reviews", {
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as HostReviewsResponseDto;
    expect(guestHostReviews.reviews).toEqual([]);

    // Empty listing_id query is treated as unfiltered per hostReviewsQuerySchema; non-UUID returns 400.
    const emptyFilterRes = await app.request("/api/v1/host/reviews?listing_id=", {
      headers: { Authorization: `Bearer ${hostA.token}` },
    });
    expect(emptyFilterRes.status).toBe(200);
    expect(((await emptyFilterRes.json()) as HostReviewsResponseDto).reviews.map((r) => r.id)).toEqual([
      reviewA2.id,
      reviewA1.id,
    ]);

    const badQueryRes = await app.request("/api/v1/host/reviews?listing_id=not-a-uuid", {
      headers: { Authorization: `Bearer ${hostA.token}` },
    });
    expect(badQueryRes.status).toBe(400);
    expect(badQueryRes.headers.get("cache-control")).toBe("no-store");
    expect(((await badQueryRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
  });

  it("enforces privacy across all favorites/reviews payloads and verifies 1-1 contracts/openapi.yaml parity", async () => {
    let clock = new Date("2028-06-01T08:00:00.000Z");
    const app = buildTestApp({ now: () => clock });
    const contract = loadOpenApiContract();
    const city = `ContractCity-${runTag}`;

    // 1. Verify all 5 new paths / 6 operations, operationIds, tags, and parameters.
    const listFavOp = contract.paths["/api/v1/favorites"]?.get;
    const addFavOp = contract.paths["/api/v1/favorites/{listingId}"]?.put;
    const removeFavOp = contract.paths["/api/v1/favorites/{listingId}"]?.delete;
    const createReviewOp = contract.paths["/api/v1/bookings/{bookingId}/review"]?.post;
    const replyReviewOp = contract.paths["/api/v1/reviews/{reviewId}/reply"]?.post;
    const listHostReviewsOp = contract.paths["/api/v1/host/reviews"]?.get;

    expect(listFavOp?.operationId).toBe("listFavorites");
    expect(addFavOp?.operationId).toBe("addFavorite");
    expect(removeFavOp?.operationId).toBe("removeFavorite");
    expect(createReviewOp?.operationId).toBe("createBookingReview");
    expect(replyReviewOp?.operationId).toBe("replyToReview");
    expect(listHostReviewsOp?.operationId).toBe("listHostReviews");

    for (const op of [listFavOp, addFavOp, removeFavOp]) {
      expect(op?.tags).toEqual(["Favorites"]);
    }
    for (const op of [createReviewOp, replyReviewOp, listHostReviewsOp]) {
      expect(op?.tags).toEqual(["Reviews"]);
    }

    expect((addFavOp?.parameters ?? []).map((p) => `${p.in}:${p.name}`)).toEqual([
      "path:listingId",
    ]);
    expect((removeFavOp?.parameters ?? []).map((p) => `${p.in}:${p.name}`)).toEqual([
      "path:listingId",
    ]);
    expect((createReviewOp?.parameters ?? []).map((p) => `${p.in}:${p.name}`)).toEqual([
      "path:bookingId",
    ]);
    expect((replyReviewOp?.parameters ?? []).map((p) => `${p.in}:${p.name}`)).toEqual([
      "path:reviewId",
    ]);
    expect((listHostReviewsOp?.parameters ?? []).map((p) => `${p.in}:${p.name}`)).toEqual([
      "query:listing_id",
    ]);

    // 2. Verify all 14 new schemas declare additionalProperties: false.
    const schemas = contract.components.schemas;
    const newSchemas = [
      schemas.ReviewAuthor,
      schemas.ReviewItem,
      schemas.HostReviewListingSummary,
      schemas.HostReviewItem,
      schemas.ListingRatingSummary,
      schemas.CreateBookingReviewRequest,
      schemas.CreateBookingReviewResponse,
      schemas.ReplyToReviewRequest,
      schemas.ReplyToReviewResponse,
      schemas.HostReviewsResponse,
      schemas.FavoriteItem,
      schemas.FavoritesListResponse,
      schemas.AddFavoriteResponse,
      schemas.RemoveFavoriteResponse,
    ];
    for (const schema of newSchemas) {
      expect(schema.additionalProperties).toBe(false);
    }

    // 3. Exercise live API responses for every new and extended endpoint.
    const host = await registerAccount(app, "p12-con-host", "Diana Host", "+1-555-7700112");
    const guest = await registerAccount(app, "p12-con-guest", "Caleb Guest", "+1-555-8800223");
    const outsider = await registerAccount(app, "p12-con-out", "Aria Viewer", "+1-555-9900334");
    const listing = await createHostListing(app, host.token, {
      title: `Contract Loft ${runTag}`,
      city,
    });

    const addFavBody = (await (
      await app.request(`/api/v1/favorites/${listing.id}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as AddFavoriteResponseDto;
    const listFavBody = (await (
      await app.request("/api/v1/favorites", {
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as FavoritesListResponseDto;
    const removeFavBody = (await (
      await app.request(`/api/v1/favorites/${listing.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as RemoveFavoriteResponseDto;

    const booking = await createCompletedBooking(
      app,
      host.token,
      guest.token,
      listing.id,
      "2028-06-05",
      "2028-06-07",
      "2028-06-08T00:05:00.000Z",
    );

    const createReviewRequest = {
      rating: 5,
      comment: "Wonderful stay with crisp linens and calm views.",
    };
    clock = new Date("2028-06-08T10:00:00.000Z");
    const createReviewBody = (await (
      await sendJson(
        app,
        "POST",
        `/api/v1/bookings/${booking.id}/review`,
        createReviewRequest,
        { Authorization: `Bearer ${guest.token}` },
      )
    ).json()) as CreateBookingReviewResponseDto;

    const replyReviewRequest = {
      host_reply: "Thank you Caleb! Delighted you enjoyed the view.",
    };
    clock = new Date("2028-06-08T12:00:00.000Z");
    const replyReviewBody = (await (
      await sendJson(
        app,
        "POST",
        `/api/v1/reviews/${createReviewBody.review.id}/reply`,
        replyReviewRequest,
        { Authorization: `Bearer ${host.token}` },
      )
    ).json()) as ReplyToReviewResponseDto;

    const hostReviewsBody = (await (
      await app.request("/api/v1/host/reviews", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as HostReviewsResponseDto;

    const outsiderSearchBody = (await (
      await app.request(`/api/v1/listings?q=${encodeURIComponent(city)}`, {
        headers: { Authorization: `Bearer ${outsider.token}` },
      })
    ).json()) as PublicListingsSearchResponseBody;

    const outsiderListingDetailBody = (await (
      await app.request(`/api/v1/listings/${listing.id}`, {
        headers: { Authorization: `Bearer ${outsider.token}` },
      })
    ).json()) as PublicListingDetailResponseDto;

    const tripsBody = (await (
      await app.request("/api/v1/bookings/trips", {
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as GuestTripsResponseDto;

    const bookingDetailBody = (await (
      await app.request(`/api/v1/bookings/${booking.id}`, {
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as BookingRequestResponseDto;

    // 4. Privacy: no private address, check-in instructions, email, or phone in favorites, reviews, or unprivileged detail.
    const allSecrets = [
      SECRET_ADDRESS,
      SECRET_CHECK_IN,
      host.email,
      guest.email,
      outsider.email,
      host.phone,
      guest.phone,
      outsider.phone,
    ];
    for (const payload of [
      addFavBody,
      listFavBody,
      removeFavBody,
      createReviewBody,
      replyReviewBody,
      hostReviewsBody,
      outsiderSearchBody,
      outsiderListingDetailBody,
      tripsBody,
      bookingDetailBody.booking.review,
      bookingDetailBody.booking.host,
    ]) {
      assertPrivacySafePayload(payload, allSecrets);
    }

    // 5. Assert 1-1 JSON key parity for all 14 new schemas and all 5 extended schemas.
    const expectKeysMatchSchema = (obj: object, schema: OpenApiSchemaObject): void => {
      const actualKeys = Object.keys(obj).sort();
      expect(actualKeys).toEqual([...(schema.required ?? [])].sort());
      expect(actualKeys).toEqual(Object.keys(schema.properties ?? {}).sort());
    };

    const firstFav = listFavBody.favorites[0];
    const firstHostReview = hostReviewsBody.reviews[0];
    const firstTrip = tripsBody.trips[0];
    const firstSearchListing = outsiderSearchBody.listings[0];
    expect(firstFav).toBeDefined();
    expect(firstHostReview).toBeDefined();
    expect(firstTrip).toBeDefined();
    expect(firstSearchListing).toBeDefined();
    if (!firstFav || !firstHostReview || !firstTrip || !firstSearchListing) {
      throw new Error("Expected populated contract fixtures");
    }

    expectKeysMatchSchema(createReviewRequest, schemas.CreateBookingReviewRequest);
    expectKeysMatchSchema(createReviewBody, schemas.CreateBookingReviewResponse);
    expectKeysMatchSchema(createReviewBody.review, schemas.ReviewItem);
    expectKeysMatchSchema(createReviewBody.review.guest, schemas.ReviewAuthor);
    expectKeysMatchSchema(createReviewBody.listing_rating, schemas.ListingRatingSummary);
    expectKeysMatchSchema(replyReviewRequest, schemas.ReplyToReviewRequest);
    expectKeysMatchSchema(replyReviewBody, schemas.ReplyToReviewResponse);
    expectKeysMatchSchema(replyReviewBody.review, schemas.ReviewItem);
    expectKeysMatchSchema(hostReviewsBody, schemas.HostReviewsResponse);
    expectKeysMatchSchema(firstHostReview, schemas.HostReviewItem);
    expectKeysMatchSchema(firstHostReview.listing, schemas.HostReviewListingSummary);
    expectKeysMatchSchema(addFavBody, schemas.AddFavoriteResponse);
    expectKeysMatchSchema(addFavBody.favorite, schemas.FavoriteItem);
    expectKeysMatchSchema(addFavBody.favorite.listing, schemas.PublicListingSummary);
    expectKeysMatchSchema(listFavBody, schemas.FavoritesListResponse);
    expectKeysMatchSchema(firstFav, schemas.FavoriteItem);
    expectKeysMatchSchema(firstFav.listing, schemas.PublicListingSummary);
    expectKeysMatchSchema(removeFavBody, schemas.RemoveFavoriteResponse);

    // Extended existing schemas (PublicListingSummary, PublicListingDetail, PublicListingDetailResponse, GuestBookingSummary, GuestBookingDetail).
    expectKeysMatchSchema(firstSearchListing, schemas.PublicListingSummary);
    expectKeysMatchSchema(outsiderListingDetailBody, schemas.PublicListingDetailResponse);
    expect(Object.keys(outsiderListingDetailBody.listing).sort()).toEqual(
      [...(schemas.PublicListingDetail.required ?? [])].sort(),
    );
    expectKeysMatchSchema(firstTrip, schemas.GuestBookingSummary);
    // Completed booking detail legitimately includes optional full_address & check_in_instructions alongside required keys.
    expect(Object.keys(bookingDetailBody.booking).sort()).toEqual(
      Object.keys(schemas.GuestBookingDetail.properties ?? {}).sort(),
    );
  });
});
