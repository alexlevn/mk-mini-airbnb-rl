import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  MAX_AVATAR_BYTES,
  MAX_LISTING_PHOTOS,
  SESSION_COOKIE_NAME,
  parseConfig,
} from "@mini-airbnb/core";
import { createDbPool, listings, pingDatabase, users } from "@mini-airbnb/db";
import { createApp } from "../src/app.js";
import type { AuthUser } from "../src/middleware/auth-guard.js";
import type {
  HostListingDto,
  ListingPhotoDto,
  PublicListingSummaryDto,
} from "../src/routes/listings.js";

interface OpenApiSchemaObject {
  readonly required?: readonly string[];
  readonly properties?: Record<string, unknown>;
}

interface OpenApiDoc {
  readonly paths: Record<string, Record<string, unknown>>;
  readonly components: {
    readonly schemas: {
      readonly ListingPhoto: OpenApiSchemaObject;
      readonly HostListing: OpenApiSchemaObject;
      readonly PublicListingSummary: OpenApiSchemaObject;
      readonly HostListingResponse: OpenApiSchemaObject;
      readonly HostListingsResponse: OpenApiSchemaObject;
      readonly ListingPhotoCreatedResponse: OpenApiSchemaObject;
      readonly PublicListingsResponse: OpenApiSchemaObject;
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
const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x14, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

const config = parseConfig();
const { pool, db } = createDbPool(config.testDatabaseUrl, { max: 4 });
const tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-airbnb-listings-test-"));
const createdEmails: string[] = [];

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

function buildTestApp(options: { readonly now?: () => Date; readonly uploadsDir?: string } = {}) {
  return createApp({
    db,
    pingDb: () => pingDatabase(db),
    mailerConfig: { host: config.smtpHost, port: config.smtpPort },
    corsOrigins: config.corsOrigins,
    webBaseUrl: config.webBaseUrl,
    uploadsDir: options.uploadsDir ?? tempUploadsDir,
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

function buildListingPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: "Sunlit Loft Near Old Quarter",
    description: "Bright corner loft with quiet workspace and balcony views.",
    property_type: "apartment",
    city: "Hanoi",
    neighborhood: "Hoan Kiem",
    full_address: "42 Hang Bac Street, Apt 5B",
    check_in_instructions: "Keypad code 4829# at the courtyard gate.",
    house_rules: "No smoking indoors. Quiet hours after 10 PM.",
    max_guests: 4,
    bedrooms: 2,
    beds: 2,
    bathrooms: 1.5,
    amenities: ["wifi", "kitchen", "ac", "workspace"],
    nightly_price_cents: 12500,
    cleaning_fee_cents: 2500,
    min_nights: 2,
    cancellation_policy: "moderate",
    ...overrides,
  };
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
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function uploadPhoto(
  app: ReturnType<typeof createApp>,
  listingId: string,
  bytes: Uint8Array<ArrayBuffer>,
  filename: string,
  mimeType: string,
  headers: Record<string, string>,
): Promise<Response> {
  const form = new FormData();
  form.append("photo", new File([bytes], filename, { type: mimeType }));
  return app.request(`/api/v1/host/listings/${listingId}/photos`, {
    method: "POST",
    headers,
    body: form,
  });
}

function listFilesInListingsUploads(uploadsRoot: string): string[] {
  const dir = path.join(uploadsRoot, "listings");
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs.readdirSync(dir).sort();
}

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

describe("Host listings CRUD & publish gate (AC-P0-2.1)", () => {
  it("creates draft listings with full attributes via both Cookie and Bearer auth and ignores client status", async () => {
    let clock = new Date("2026-06-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => clock });
    const host = await registerTestUser(app, "host-create", "Alex Host");

    const cookieRes = await sendJson(
      app,
      "POST",
      "/api/v1/host/listings",
      buildListingPayload({
        title: "Cookie Auth Garden Studio",
        amenities: ["wifi", "ac", "wifi", "workspace"],
        status: "published",
      }),
      { Cookie: host.cookie },
    );
    expect(cookieRes.status).toBe(201);
    expect(cookieRes.headers.get("cache-control")).toBe("no-store");
    const cookieBody = (await cookieRes.json()) as { listing: HostListingDto };
    expect(cookieBody.listing.host_id).toBe(host.user.id);
    expect(cookieBody.listing.status).toBe("draft");
    expect(cookieBody.listing.bathrooms).toBe(1.5);
    expect(typeof cookieBody.listing.bathrooms).toBe("number");
    expect(cookieBody.listing.amenities).toEqual(["wifi", "ac", "workspace"]);
    expect(cookieBody.listing.cleaning_fee_cents).toBe(2500);
    expect(cookieBody.listing.min_nights).toBe(2);
    expect(cookieBody.listing.cancellation_policy).toBe("moderate");
    expect(cookieBody.listing.avg_rating).toBeNull();
    expect(cookieBody.listing.review_count).toBe(0);
    expect(cookieBody.listing.photos).toEqual([]);

    clock = new Date("2026-06-01T10:05:00.000Z");
    const bearerRes = await sendJson(
      app,
      "POST",
      "/api/v1/host/listings",
      buildListingPayload({ title: "Bearer Auth Riverside Villa", property_type: "villa" }),
      { Authorization: `Bearer ${host.token}` },
    );
    expect(bearerRes.status).toBe(201);
    const bearerBody = (await bearerRes.json()) as { listing: HostListingDto };
    expect(bearerBody.listing.status).toBe("draft");

    const listRes = await app.request("/api/v1/host/listings", {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(listRes.status).toBe(200);
    expect(listRes.headers.get("cache-control")).toBe("no-store");
    const listBody = (await listRes.json()) as { listings: HostListingDto[] };
    expect(listBody.listings.map((item) => item.id)).toEqual([
      bearerBody.listing.id,
      cookieBody.listing.id,
    ]);

    // Draft listings must never appear in the public feed.
    const publicRes = await app.request("/api/v1/listings");
    expect(publicRes.status).toBe(200);
    const publicBody = (await publicRes.json()) as { listings: PublicListingSummaryDto[] };
    expect(publicBody.listings.some((item) => item.id === cookieBody.listing.id)).toBe(false);
    expect(publicBody.listings.some((item) => item.id === bearerBody.listing.id)).toBe(false);
  });

  it("blocks publishing when photos or required publish fields are missing and preserves draft status", async () => {
    const app = buildTestApp();
    const host = await registerTestUser(app, "host-gate", "Gate Host");

    const completeDraftRes = await sendJson(
      app,
      "POST",
      "/api/v1/host/listings",
      buildListingPayload(),
      { Authorization: `Bearer ${host.token}` },
    );
    expect(completeDraftRes.status).toBe(201);
    const completeDraft = ((await completeDraftRes.json()) as { listing: HostListingDto }).listing;

    const noPhotoPublishRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${completeDraft.id}/status`,
      { status: "published" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(noPhotoPublishRes.status).toBe(400);
    const noPhotoErr = (await noPhotoPublishRes.json()) as ErrorResponseBody;
    expect(noPhotoErr.error.code).toBe("PUBLISH_REQUIREMENTS_NOT_MET");
    expect(noPhotoErr.error.details.missing_fields).toEqual(["photos"]);
    expect(Array.isArray(noPhotoErr.error.details.issues)).toBe(true);

    const incompleteDraftRes = await sendJson(
      app,
      "POST",
      "/api/v1/host/listings",
      buildListingPayload({
        description: "",
        full_address: "",
        nightly_price_cents: 0,
      }),
      { Authorization: `Bearer ${host.token}` },
    );
    expect(incompleteDraftRes.status).toBe(201);
    const incompleteDraft = ((await incompleteDraftRes.json()) as { listing: HostListingDto })
      .listing;

    const incompletePublishRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${incompleteDraft.id}/status`,
      { status: "published" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(incompletePublishRes.status).toBe(400);
    const incompleteErr = (await incompletePublishRes.json()) as ErrorResponseBody;
    expect(incompleteErr.error.code).toBe("PUBLISH_REQUIREMENTS_NOT_MET");
    expect(incompleteErr.error.details.missing_fields).toEqual(
      expect.arrayContaining(["description", "full_address", "nightly_price_cents", "photos"]),
    );

    const reloadRes = await app.request(`/api/v1/host/listings/${incompleteDraft.id}`, {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(reloadRes.status).toBe(200);
    const reloaded = ((await reloadRes.json()) as { listing: HostListingDto }).listing;
    expect(reloaded.status).toBe("draft");
  });

  it("supports partial updates without clobbering omitted fields and prevents breaking published invariants", async () => {
    const app = buildTestApp();
    const host = await registerTestUser(app, "host-patch", "Patch Host");

    const createRes = await sendJson(
      app,
      "POST",
      "/api/v1/host/listings",
      buildListingPayload(),
      { Authorization: `Bearer ${host.token}` },
    );
    const listing = ((await createRes.json()) as { listing: HostListingDto }).listing;

    const emptyPatchRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${listing.id}`,
      {},
      { Authorization: `Bearer ${host.token}` },
    );
    expect(emptyPatchRes.status).toBe(400);
    expect(((await emptyPatchRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    const partialPatchRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${listing.id}`,
      {
        title: "Updated Sunlit Loft",
        bathrooms: 2.5,
      },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(partialPatchRes.status).toBe(200);
    const patched = ((await partialPatchRes.json()) as { listing: HostListingDto }).listing;
    expect(patched.title).toBe("Updated Sunlit Loft");
    expect(patched.bathrooms).toBe(2.5);
    expect(patched.description).toBe(listing.description);
    expect(patched.full_address).toBe(listing.full_address);
    expect(patched.check_in_instructions).toBe(listing.check_in_instructions);
    expect(patched.amenities).toEqual(listing.amenities);
    expect(patched.nightly_price_cents).toBe(listing.nightly_price_cents);

    // Upload a photo and publish, then verify clearing required fields is rejected.
    const uploadRes = await uploadPhoto(
      app,
      listing.id,
      VALID_PNG_BYTES,
      "cover.png",
      "image/png",
      { Authorization: `Bearer ${host.token}` },
    );
    expect(uploadRes.status).toBe(201);

    const publishRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${listing.id}/status`,
      { status: "published" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(publishRes.status).toBe(200);

    const invalidPublishedPatch = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${listing.id}`,
      { description: "", nightly_price_cents: 0 },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(invalidPublishedPatch.status).toBe(400);
    const invalidErr = (await invalidPublishedPatch.json()) as ErrorResponseBody;
    expect(invalidErr.error.code).toBe("PUBLISH_REQUIREMENTS_NOT_MET");
    expect(invalidErr.error.details.missing_fields).toEqual(
      expect.arrayContaining(["description", "nightly_price_cents"]),
    );

    const afterFailedPatch = await app.request(`/api/v1/host/listings/${listing.id}`, {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    const stillValid = ((await afterFailedPatch.json()) as { listing: HostListingDto }).listing;
    expect(stillValid.description).toBe(listing.description);
    expect(stillValid.nightly_price_cents).toBe(listing.nightly_price_cents);
  });
});

describe("Listing photos 1-15, serving, reorder, cover, delete, publish/unlist & privacy (AC-P0-2.2)", () => {
  it("enforces 1-15 photo cap, validates image bytes/size, serves uploads, reorders, sets cover, deletes, publishes with privacy, and unlists", async () => {
    const isolatedUploadsDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "mini-airbnb-listings-gallery-"),
    );

    try {
      const app = buildTestApp({ uploadsDir: isolatedUploadsDir });
      const host = await registerTestUser(app, "host-gallery", "Gallery Host");
      const authHeaders = { Authorization: `Bearer ${host.token}` };

      const createRes = await sendJson(
        app,
        "POST",
        "/api/v1/host/listings",
        buildListingPayload({
          title: "Coastal Retreat with Terrace",
          full_address: "99 Secret Beach Lane, Unit 12",
          check_in_instructions: "Lockbox under the planter, code 9090.",
        }),
        authHeaders,
      );
      expect(createRes.status).toBe(201);
      const listing = ((await createRes.json()) as { listing: HostListingDto }).listing;

      // Reject forged file, oversized file, and missing file without writing orphans.
      const forgedBytes = new Uint8Array(Buffer.from("not actually a png file"));
      const forgedRes = await uploadPhoto(
        app,
        listing.id,
        forgedBytes,
        "forged.png",
        "image/png",
        authHeaders,
      );
      expect(forgedRes.status).toBe(400);
      expect(((await forgedRes.json()) as ErrorResponseBody).error.code).toBe("INVALID_FILE_TYPE");

      const oversizedBytes = new Uint8Array(MAX_AVATAR_BYTES + 1);
      oversizedBytes.set(VALID_PNG_BYTES, 0);
      const oversizedRes = await uploadPhoto(
        app,
        listing.id,
        oversizedBytes,
        "huge.png",
        "image/png",
        authHeaders,
      );
      expect(oversizedRes.status).toBe(400);
      expect(((await oversizedRes.json()) as ErrorResponseBody).error.code).toBe("FILE_TOO_LARGE");

      const missingRes = await app.request(`/api/v1/host/listings/${listing.id}/photos`, {
        method: "POST",
        headers: authHeaders,
        body: new FormData(),
      });
      expect(missingRes.status).toBe(400);
      expect(((await missingRes.json()) as ErrorResponseBody).error.code).toBe("MISSING_FILE");
      expect(listFilesInListingsUploads(isolatedUploadsDir)).toHaveLength(0);

      // Upload 14 valid photos sequentially, then race 2 concurrent uploads for the 15th slot
      // so we prove both the 15-photo cap and orphan-file cleanup under concurrent contention.
      const variants: ReadonlyArray<{
        bytes: Uint8Array<ArrayBuffer>;
        name: string;
        mime: string;
        ext: string;
      }> = [
        { bytes: VALID_JPEG_BYTES, name: "photo.jpg", mime: "image/jpeg", ext: ".jpg" },
        { bytes: VALID_PNG_BYTES, name: "photo.png", mime: "image/png", ext: ".png" },
        { bytes: VALID_WEBP_BYTES, name: "photo.webp", mime: "image/webp", ext: ".webp" },
      ];

      const uploadedPhotos: ListingPhotoDto[] = [];
      for (let i = 0; i < MAX_LISTING_PHOTOS - 1; i += 1) {
        const variant = variants[i % variants.length]!;
        const res = await uploadPhoto(
          app,
          listing.id,
          variant.bytes,
          `${i}-${variant.name}`,
          variant.mime,
          authHeaders,
        );
        expect(res.status).toBe(201);
        const body = (await res.json()) as { listing: HostListingDto; photo: ListingPhotoDto };
        expect(body.photo.sort_order).toBe(i);
        expect(body.photo.url.startsWith("/uploads/listings/")).toBe(true);
        expect(body.photo.url.endsWith(variant.ext)).toBe(true);
        expect(body.listing.photos).toHaveLength(i + 1);
        uploadedPhotos.push(body.photo);
      }

      const lastVariant = variants[(MAX_LISTING_PHOTOS - 1) % variants.length]!;
      const [raceResA, raceResB] = await Promise.all([
        uploadPhoto(
          app,
          listing.id,
          lastVariant.bytes,
          "14-a.webp",
          lastVariant.mime,
          authHeaders,
        ),
        uploadPhoto(
          app,
          listing.id,
          lastVariant.bytes,
          "14-b.webp",
          lastVariant.mime,
          authHeaders,
        ),
      ]);
      const raceStatuses = [raceResA.status, raceResB.status].sort((a, b) => a - b);
      expect(raceStatuses).toEqual([201, 400]);

      const winnerRes = raceResA.status === 201 ? raceResA : raceResB;
      const loserRes = raceResA.status === 400 ? raceResA : raceResB;
      const winnerBody = (await winnerRes.json()) as {
        listing: HostListingDto;
        photo: ListingPhotoDto;
      };
      expect(winnerBody.photo.sort_order).toBe(MAX_LISTING_PHOTOS - 1);
      expect(winnerBody.listing.photos).toHaveLength(MAX_LISTING_PHOTOS);
      uploadedPhotos.push(winnerBody.photo);
      expect(((await loserRes.json()) as ErrorResponseBody).error.code).toBe(
        "PHOTO_LIMIT_EXCEEDED",
      );

      expect(listFilesInListingsUploads(isolatedUploadsDir)).toHaveLength(MAX_LISTING_PHOTOS);

      // Subsequent 16th upload must also fail fast with PHOTO_LIMIT_EXCEEDED and zero orphans.
      const sixteenthRes = await uploadPhoto(
        app,
        listing.id,
        VALID_PNG_BYTES,
        "sixteenth.png",
        "image/png",
        authHeaders,
      );
      expect(sixteenthRes.status).toBe(400);
      expect(((await sixteenthRes.json()) as ErrorResponseBody).error.code).toBe(
        "PHOTO_LIMIT_EXCEEDED",
      );
      expect(listFilesInListingsUploads(isolatedUploadsDir)).toHaveLength(MAX_LISTING_PHOTOS);

      // Serve uploaded JPEG, PNG, and WebP photos through GET /uploads/*.
      for (let i = 0; i < 3; i += 1) {
        const photo = uploadedPhotos[i]!;
        const expectedMime = variants[i]!.mime;
        const serveRes = await app.request(photo.url);
        expect(serveRes.status).toBe(200);
        expect(serveRes.headers.get("content-type")).toBe(expectedMime);
        expect(serveRes.headers.get("x-content-type-options")).toBe("nosniff");
      }

      // Reorder photos (reverse order).
      const reversedIds = [...uploadedPhotos].reverse().map((photo) => photo.id);
      const reorderRes = await sendJson(
        app,
        "PUT",
        `/api/v1/host/listings/${listing.id}/photos/order`,
        { photo_ids: reversedIds },
        authHeaders,
      );
      expect(reorderRes.status).toBe(200);
      const reorderedListing = ((await reorderRes.json()) as { listing: HostListingDto }).listing;
      expect(reorderedListing.photos.map((photo) => photo.id)).toEqual(reversedIds);
      expect(reorderedListing.photos.map((photo) => photo.sort_order)).toEqual(
        reversedIds.map((_, index) => index),
      );

      // Invalid reorder sets (missing ID or unknown ID) return 400 VALIDATION_ERROR.
      const incompleteOrderRes = await sendJson(
        app,
        "PUT",
        `/api/v1/host/listings/${listing.id}/photos/order`,
        { photo_ids: reversedIds.slice(0, 5) },
        authHeaders,
      );
      expect(incompleteOrderRes.status).toBe(400);
      expect(((await incompleteOrderRes.json()) as ErrorResponseBody).error.code).toBe(
        "VALIDATION_ERROR",
      );

      // Promote photo at index 3 to cover (sort_order = 0).
      const targetCoverId = reversedIds[3]!;
      const coverRes = await app.request(
        `/api/v1/host/listings/${listing.id}/photos/${targetCoverId}/cover`,
        { method: "PATCH", headers: authHeaders },
      );
      expect(coverRes.status).toBe(200);
      const coveredListing = ((await coverRes.json()) as { listing: HostListingDto }).listing;
      expect(coveredListing.photos[0]?.id).toBe(targetCoverId);
      expect(coveredListing.photos[0]?.sort_order).toBe(0);
      expect(coveredListing.photos.map((photo) => photo.sort_order)).toEqual(
        coveredListing.photos.map((_, index) => index),
      );

      // Unknown photoId on cover returns 404 NOT_FOUND.
      const missingCoverRes = await app.request(
        `/api/v1/host/listings/${listing.id}/photos/${randomUUID()}/cover`,
        { method: "PATCH", headers: authHeaders },
      );
      expect(missingCoverRes.status).toBe(404);

      // Delete photos down to 2 and verify sort_order compaction & physical disk removal.
      let currentPhotos = coveredListing.photos;
      while (currentPhotos.length > 2) {
        const photoToDelete = currentPhotos[currentPhotos.length - 1]!;
        const diskPath = path.join(
          isolatedUploadsDir,
          photoToDelete.url.replace(/^\/uploads\//, ""),
        );
        expect(fs.existsSync(diskPath)).toBe(true);

        const delRes = await app.request(
          `/api/v1/host/listings/${listing.id}/photos/${photoToDelete.id}`,
          { method: "DELETE", headers: authHeaders },
        );
        expect(delRes.status).toBe(200);
        const delBody = (await delRes.json()) as { listing: HostListingDto };
        currentPhotos = delBody.listing.photos;
        expect(currentPhotos.map((photo) => photo.sort_order)).toEqual(
          currentPhotos.map((_, index) => index),
        );
        expect(fs.existsSync(diskPath)).toBe(false);
      }
      expect(listFilesInListingsUploads(isolatedUploadsDir)).toHaveLength(2);

      // Publish listing and verify it appears in public GET /api/v1/listings without private fields.
      const publishRes = await sendJson(
        app,
        "PATCH",
        `/api/v1/host/listings/${listing.id}/status`,
        { status: "published" },
        authHeaders,
      );
      expect(publishRes.status).toBe(200);
      const publishedListing = ((await publishRes.json()) as { listing: HostListingDto }).listing;
      expect(publishedListing.status).toBe("published");

      const publicRes = await app.request("/api/v1/listings");
      expect(publicRes.status).toBe(200);
      expect(publicRes.headers.get("cache-control")).toBe("no-store");
      const publicBody = (await publicRes.json()) as { listings: Record<string, unknown>[] };
      const publicItem = publicBody.listings.find((item) => item.id === listing.id);
      expect(publicItem).toBeDefined();
      expect(publicItem?.title).toBe("Coastal Retreat with Terrace");
      expect(publicItem?.city).toBe("Hanoi");
      expect(publicItem?.neighborhood).toBe("Hoan Kiem");
      expect(publicItem?.bathrooms).toBe(1.5);
      expect(publicItem?.nightly_price_cents).toBe(12500);
      expect(Array.isArray(publicItem?.photos)).toBe(true);
      expect((publicItem?.photos as ListingPhotoDto[]).length).toBe(2);
      expect("full_address" in (publicItem ?? {})).toBe(false);
      expect("check_in_instructions" in (publicItem ?? {})).toBe(false);

      // Delete down to 1 photo while published, then block deleting the final photo.
      const deleteSecondRes = await app.request(
        `/api/v1/host/listings/${listing.id}/photos/${currentPhotos[1]!.id}`,
        { method: "DELETE", headers: authHeaders },
      );
      expect(deleteSecondRes.status).toBe(200);
      const onePhotoLeft = ((await deleteSecondRes.json()) as { listing: HostListingDto }).listing;
      expect(onePhotoLeft.photos).toHaveLength(1);

      const lastPhotoId = onePhotoLeft.photos[0]!.id;
      const lastPhotoDiskPath = path.join(
        isolatedUploadsDir,
        onePhotoLeft.photos[0]!.url.replace(/^\/uploads\//, ""),
      );
      const deleteLastRes = await app.request(
        `/api/v1/host/listings/${listing.id}/photos/${lastPhotoId}`,
        { method: "DELETE", headers: authHeaders },
      );
      expect(deleteLastRes.status).toBe(400);
      expect(((await deleteLastRes.json()) as ErrorResponseBody).error.code).toBe(
        "CANNOT_DELETE_LAST_PHOTO",
      );
      expect(fs.existsSync(lastPhotoDiskPath)).toBe(true);

      // Unlist -> immediately disappears from GET /api/v1/listings and allows removing last photo.
      const unlistRes = await sendJson(
        app,
        "PATCH",
        `/api/v1/host/listings/${listing.id}/status`,
        { status: "unlisted" },
        authHeaders,
      );
      expect(unlistRes.status).toBe(200);
      expect(((await unlistRes.json()) as { listing: HostListingDto }).listing.status).toBe(
        "unlisted",
      );

      const publicAfterUnlistRes = await app.request("/api/v1/listings");
      expect(publicAfterUnlistRes.status).toBe(200);
      const publicAfterUnlist = (await publicAfterUnlistRes.json()) as {
        listings: PublicListingSummaryDto[];
      };
      expect(publicAfterUnlist.listings.some((item) => item.id === listing.id)).toBe(false);

      const deleteAfterUnlistRes = await app.request(
        `/api/v1/host/listings/${listing.id}/photos/${lastPhotoId}`,
        { method: "DELETE", headers: authHeaders },
      );
      expect(deleteAfterUnlistRes.status).toBe(200);
      expect(listFilesInListingsUploads(isolatedUploadsDir)).toHaveLength(0);

      // Suspended listings cannot have status changed by the host.
      await db
        .update(listings)
        .set({ status: "suspended" })
        .where(eq(listings.id, listing.id));
      const suspendedStatusRes = await sendJson(
        app,
        "PATCH",
        `/api/v1/host/listings/${listing.id}/status`,
        { status: "draft" },
        authHeaders,
      );
      expect(suspendedStatusRes.status).toBe(403);
      expect(((await suspendedStatusRes.json()) as ErrorResponseBody).error.code).toBe("FORBIDDEN");
    } finally {
      fs.rmSync(isolatedUploadsDir, { recursive: true, force: true });
    }
  });
});

describe("Ownership guard (403 FORBIDDEN) & authentication (401)", () => {
  it("rejects unauthenticated requests with 401 and blocks Host B (even in host mode) with 403 across all mutations", async () => {
    const app = buildTestApp();
    const hostA = await registerTestUser(app, "owner-a", "Owner A");
    const hostB = await registerTestUser(app, "intruder-b", "Intruder B");

    // Explicitly switch Host B into active_mode = "host" to prove mode is never an ownership bypass.
    const modeRes = await sendJson(
      app,
      "PATCH",
      "/api/v1/profile/mode",
      { active_mode: "host" },
      { Authorization: `Bearer ${hostB.token}` },
    );
    expect(modeRes.status).toBe(200);

    const createRes = await sendJson(
      app,
      "POST",
      "/api/v1/host/listings",
      buildListingPayload({ title: "Host A Private Loft" }),
      { Authorization: `Bearer ${hostA.token}` },
    );
    expect(createRes.status).toBe(201);
    const listingA = ((await createRes.json()) as { listing: HostListingDto }).listing;

    const photoRes = await uploadPhoto(
      app,
      listingA.id,
      VALID_PNG_BYTES,
      "host-a.png",
      "image/png",
      { Authorization: `Bearer ${hostA.token}` },
    );
    expect(photoRes.status).toBe(201);
    const photoA = ((await photoRes.json()) as { photo: ListingPhotoDto }).photo;

    // Unauthenticated checks (401).
    const unauthRequests: Array<Response | Promise<Response>> = [
      app.request("/api/v1/host/listings"),
      sendJson(app, "POST", "/api/v1/host/listings", buildListingPayload()),
      app.request(`/api/v1/host/listings/${listingA.id}`),
      sendJson(app, "PATCH", `/api/v1/host/listings/${listingA.id}`, { title: "Unauth Edit" }),
      sendJson(app, "PATCH", `/api/v1/host/listings/${listingA.id}/status`, { status: "unlisted" }),
      uploadPhoto(app, listingA.id, VALID_PNG_BYTES, "x.png", "image/png", {}),
      sendJson(app, "PUT", `/api/v1/host/listings/${listingA.id}/photos/order`, {
        photo_ids: [photoA.id],
      }),
      app.request(`/api/v1/host/listings/${listingA.id}/photos/${photoA.id}/cover`, {
        method: "PATCH",
      }),
      app.request(`/api/v1/host/listings/${listingA.id}/photos/${photoA.id}`, {
        method: "DELETE",
      }),
    ];
    for (const reqPromise of unauthRequests) {
      const res = await reqPromise;
      expect(res.status).toBe(401);
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");
    }

    // Host B trying every operation on Host A's listing must receive 403 FORBIDDEN.
    const hostBHeaders = { Authorization: `Bearer ${hostB.token}` };
    const forbiddenChecks: Array<Response | Promise<Response>> = [
      app.request(`/api/v1/host/listings/${listingA.id}`, { headers: hostBHeaders }),
      // Empty / invalid body must still yield 403 because ownership check runs before parseBody.
      sendJson(app, "PATCH", `/api/v1/host/listings/${listingA.id}`, {}, hostBHeaders),
      sendJson(
        app,
        "PATCH",
        `/api/v1/host/listings/${listingA.id}/status`,
        { status: "invalid" },
        hostBHeaders,
      ),
      uploadPhoto(app, listingA.id, VALID_PNG_BYTES, "intruder.png", "image/png", hostBHeaders),
      sendJson(
        app,
        "PUT",
        `/api/v1/host/listings/${listingA.id}/photos/order`,
        { photo_ids: [] },
        hostBHeaders,
      ),
      app.request(`/api/v1/host/listings/${listingA.id}/photos/${photoA.id}/cover`, {
        method: "PATCH",
        headers: hostBHeaders,
      }),
      app.request(`/api/v1/host/listings/${listingA.id}/photos/not-a-uuid/cover`, {
        method: "PATCH",
        headers: hostBHeaders,
      }),
      app.request(`/api/v1/host/listings/${listingA.id}/photos/${photoA.id}`, {
        method: "DELETE",
        headers: hostBHeaders,
      }),
      app.request(`/api/v1/host/listings/${listingA.id}/photos/not-a-uuid`, {
        method: "DELETE",
        headers: hostBHeaders,
      }),
    ];

    for (const checkPromise of forbiddenChecks) {
      const res = await checkPromise;
      expect(res.status).toBe(403);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("FORBIDDEN");
    }

    // Verify Host A's listing and photo are completely untouched in DB.
    const verifyRes = await app.request(`/api/v1/host/listings/${listingA.id}`, {
      headers: { Authorization: `Bearer ${hostA.token}` },
    });
    expect(verifyRes.status).toBe(200);
    const verified = ((await verifyRes.json()) as { listing: HostListingDto }).listing;
    expect(verified.title).toBe("Host A Private Loft");
    expect(verified.status).toBe("draft");
    expect(verified.photos.map((photo) => photo.id)).toEqual([photoA.id]);

    // Invalid UUIDs -> 400 VALIDATION_ERROR; unknown UUIDs -> 404 NOT_FOUND.
    const badIdRes = await app.request("/api/v1/host/listings/not-a-uuid", {
      headers: { Authorization: `Bearer ${hostA.token}` },
    });
    expect(badIdRes.status).toBe(400);
    expect(((await badIdRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    const notFoundRes = await app.request(`/api/v1/host/listings/${randomUUID()}`, {
      headers: { Authorization: `Bearer ${hostA.token}` },
    });
    expect(notFoundRes.status).toBe(404);
    expect(((await notFoundRes.json()) as ErrorResponseBody).error.code).toBe("NOT_FOUND");
  });
});

describe("OpenAPI contract alignment for listings", () => {
  it("matches all 8 new listing path keys, 10 operations, and exact DTO keys in contracts/openapi.yaml", async () => {
    const contract = loadOpenApiContract();

    const expectedPaths: ReadonlyArray<readonly [string, string]> = [
      ["/api/v1/host/listings", "get"],
      ["/api/v1/host/listings", "post"],
      ["/api/v1/host/listings/{listingId}", "get"],
      ["/api/v1/host/listings/{listingId}", "patch"],
      ["/api/v1/host/listings/{listingId}/status", "patch"],
      ["/api/v1/host/listings/{listingId}/photos", "post"],
      ["/api/v1/host/listings/{listingId}/photos/order", "put"],
      ["/api/v1/host/listings/{listingId}/photos/{photoId}/cover", "patch"],
      ["/api/v1/host/listings/{listingId}/photos/{photoId}", "delete"],
      ["/api/v1/listings", "get"],
    ];

    for (const [routePath, method] of expectedPaths) {
      const pathItem = contract.paths[routePath];
      expect(pathItem).toBeDefined();
      expect(pathItem?.[method]).toBeDefined();
    }

    const app = buildTestApp();
    const host = await registerTestUser(app, "contract-host", "Contract Host");
    const authHeaders = { Authorization: `Bearer ${host.token}` };

    const hostListingKeys = [...(contract.components.schemas.HostListing.required ?? [])].sort();
    const publicListingKeys = [
      ...(contract.components.schemas.PublicListingSummary.required ?? []),
    ].sort();
    const photoKeys = [...(contract.components.schemas.ListingPhoto.required ?? [])].sort();
    const hostListingRespKeys = [
      ...(contract.components.schemas.HostListingResponse.required ?? []),
    ].sort();
    const hostListingsRespKeys = [
      ...(contract.components.schemas.HostListingsResponse.required ?? []),
    ].sort();
    const photoCreatedRespKeys = [
      ...(contract.components.schemas.ListingPhotoCreatedResponse.required ?? []),
    ].sort();
    const publicListingsRespKeys = [
      ...(contract.components.schemas.PublicListingsResponse.required ?? []),
    ].sort();
    const errorKeys = [...(contract.components.schemas.ErrorResponse.required ?? [])].sort();
    const allowedErrorDetailKeys = Object.keys(
      contract.components.schemas.ErrorDetail.properties ?? {},
    );

    const createRes = await sendJson(
      app,
      "POST",
      "/api/v1/host/listings",
      buildListingPayload(),
      authHeaders,
    );
    expect(createRes.status).toBe(201);
    const createBody = (await createRes.json()) as { listing: Record<string, unknown> };
    expect(Object.keys(createBody).sort()).toEqual(hostListingRespKeys);
    expect(Object.keys(createBody.listing).sort()).toEqual(hostListingKeys);
    const listingId = String(createBody.listing.id);

    const photoRes = await uploadPhoto(
      app,
      listingId,
      VALID_PNG_BYTES,
      "contract.png",
      "image/png",
      authHeaders,
    );
    expect(photoRes.status).toBe(201);
    const photoBody = (await photoRes.json()) as {
      listing: Record<string, unknown>;
      photo: Record<string, unknown>;
    };
    expect(Object.keys(photoBody).sort()).toEqual(photoCreatedRespKeys);
    expect(Object.keys(photoBody.listing).sort()).toEqual(hostListingKeys);
    expect(Object.keys(photoBody.photo).sort()).toEqual(photoKeys);

    const publishRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${listingId}/status`,
      { status: "published" },
      authHeaders,
    );
    expect(publishRes.status).toBe(200);

    const hostListRes = await app.request("/api/v1/host/listings", { headers: authHeaders });
    const hostListBody = (await hostListRes.json()) as { listings: Record<string, unknown>[] };
    expect(Object.keys(hostListBody).sort()).toEqual(hostListingsRespKeys);
    expect(Object.keys(hostListBody.listings[0] ?? {}).sort()).toEqual(hostListingKeys);

    const publicListRes = await app.request("/api/v1/listings");
    const publicListBody = (await publicListRes.json()) as { listings: Record<string, unknown>[] };
    expect(Object.keys(publicListBody).sort()).toEqual(publicListingsRespKeys);
    const matchedPublic = publicListBody.listings.find((item) => item.id === listingId);
    expect(matchedPublic).toBeDefined();
    expect(Object.keys(matchedPublic ?? {}).sort()).toEqual(publicListingKeys);
    expect(publicListingKeys).not.toContain("full_address");
    expect(publicListingKeys).not.toContain("check_in_instructions");

    const errorRes = await app.request(`/api/v1/host/listings/${randomUUID()}`, {
      headers: authHeaders,
    });
    expect(errorRes.status).toBe(404);
    const errorBody = (await errorRes.json()) as { error: Record<string, unknown> };
    expect(Object.keys(errorBody).sort()).toEqual(errorKeys);
    for (const key of Object.keys(errorBody.error)) {
      expect(allowedErrorDetailKeys).toContain(key);
    }
  });
});
