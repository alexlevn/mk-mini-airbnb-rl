import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  BOOKING_STATUSES,
  CANCEL_PENALTY_TYPES,
  SESSION_COOKIE_NAME,
  parseConfig,
} from "@mini-airbnb/core";
import {
  bookings,
  createDbPool,
  extractPgErrorCode,
  pingDatabase,
  users,
  type ConfirmedDatesProvider,
} from "@mini-airbnb/db";
import { createApp } from "../src/app.js";
import type {
  BookingRequestResponseDto,
  GuestTripsResponseDto,
  SendBookingRequestEmailFn,
} from "../src/routes/bookings.js";
import type { HostListingDto } from "../src/routes/listings.js";

interface OpenApiSchemaObject {
  readonly required?: readonly string[];
  readonly properties?: Record<string, unknown>;
  readonly enum?: readonly string[];
}

interface OpenApiDoc {
  readonly paths: Record<string, Record<string, unknown>>;
  readonly components: {
    readonly schemas: {
      readonly BookingStatus: OpenApiSchemaObject;
      readonly CancelPenaltyType: OpenApiSchemaObject;
      readonly CreateBookingRequest: OpenApiSchemaObject;
      readonly BookingListingSummary: OpenApiSchemaObject;
      readonly PublicListingHost: OpenApiSchemaObject;
      readonly GuestBookingSummary: OpenApiSchemaObject;
      readonly GuestBookingDetail: OpenApiSchemaObject;
      readonly BookingRequestResponse: OpenApiSchemaObject;
      readonly GuestTripsResponse: OpenApiSchemaObject;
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
  readonly token: string;
  readonly cookie: string;
}

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

const config = parseConfig();
const { pool, db } = createDbPool(config.testDatabaseUrl, { max: 4 });
const tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-airbnb-bookings-test-"));
const createdEmails: string[] = [];
const createdMailpitIds = new Set<string>();

const runTag = `bk${randomUUID().slice(0, 8)}`;
const SECRET_ADDRESS = `404 Private Penthouse Lane ${runTag}, Unit 12B`;
const SECRET_CHECK_IN = `Lockbox #8841 behind planter ${runTag}`;
const SECRET_HOST_PHONE = "+1 415 555 0198";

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
    readonly sendBookingRequestEmail?: SendBookingRequestEmailFn;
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
    sendBookingRequestEmail: options.sendBookingRequestEmail,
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

async function sendJson(
  app: ReturnType<typeof createApp>,
  method: "POST" | "PATCH",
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

async function registerAccount(
  app: ReturnType<typeof createApp>,
  prefix: string,
  fullName: string,
): Promise<RegisteredAccount> {
  const email = uniqueEmail(prefix);
  const res = await sendJson(app, "POST", "/api/v1/auth/register", {
    email,
    password: "Password123!",
    full_name: fullName,
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { user: { id: string }; token: string };
  return {
    userId: body.user.id,
    email,
    fullName,
    token: body.token,
    cookie: extractCookiePair(res.headers.get("set-cookie")),
  };
}

async function createHostListing(
  app: ReturnType<typeof createApp>,
  hostToken: string,
  overrides: {
    readonly title?: string;
    readonly nightly_price_cents?: number;
    readonly cleaning_fee_cents?: number;
    readonly min_nights?: number;
    readonly max_guests?: number;
    readonly cancellation_policy?: "flexible" | "moderate" | "strict";
    readonly publish?: boolean;
  } = {},
): Promise<HostListingDto> {
  const createRes = await sendJson(
    app,
    "POST",
    "/api/v1/host/listings",
    {
      title: overrides.title ?? `Harbor Loft ${runTag}`,
      description: "Sunlit corner loft close to coffee shops and waterfront walks.",
      property_type: "apartment",
      city: "Seattle",
      neighborhood: "Belltown",
      full_address: SECRET_ADDRESS,
      check_in_instructions: SECRET_CHECK_IN,
      house_rules: "Quiet hours after 10 PM.",
      max_guests: overrides.max_guests ?? 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1.5,
      amenities: ["wifi", "kitchen", "ac"],
      nightly_price_cents: overrides.nightly_price_cents ?? 15_000,
      cleaning_fee_cents: overrides.cleaning_fee_cents ?? 5_000,
      min_nights: overrides.min_nights ?? 2,
      cancellation_policy: overrides.cancellation_policy ?? "flexible",
    },
    { Authorization: `Bearer ${hostToken}` },
  );
  expect(createRes.status).toBe(201);
  let listing = ((await createRes.json()) as { listing: HostListingDto }).listing;

  if (overrides.publish !== false) {
    const form = new FormData();
    form.append("photo", new File([VALID_PNG_BYTES], "cover.png", { type: "image/png" }));
    const uploadRes = await app.request(`/api/v1/host/listings/${listing.id}/photos`, {
      method: "POST",
      headers: { Authorization: `Bearer ${hostToken}` },
      body: form,
    });
    expect(uploadRes.status).toBe(201);

    const publishRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${listing.id}/status`,
      { status: "published" },
      { Authorization: `Bearer ${hostToken}` },
    );
    expect(publishRes.status).toBe(200);
    listing = ((await publishRes.json()) as { listing: HostListingDto }).listing;
  }

  return listing;
}

async function waitForMailpitMessages(
  recipientEmail: string,
  expectedCount: number,
  timeoutMs = 3_000,
): Promise<MailpitMessageDetail[]> {
  const deadline = Date.now() + timeoutMs;
  const target = recipientEmail.toLowerCase();

  while (Date.now() < deadline) {
    const listRes = await fetch(`${config.mailpitApiUrl}/api/v1/messages?limit=50`);
    expect(listRes.ok).toBe(true);
    const listBody = (await listRes.json()) as MailpitMessagesResponse;
    const matches = listBody.messages.filter((msg) =>
      msg.To.some((addr) => addr.Address.toLowerCase() === target),
    );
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

  throw new Error(
    `Timed out waiting for ${expectedCount} Mailpit messages to ${recipientEmail}`,
  );
}

afterAll(async () => {
  if (createdEmails.length > 0) {
    await db.delete(users).where(inArray(users.email, createdEmails));
  }
  if (createdMailpitIds.size > 0) {
    try {
      await fetch(`${config.mailpitApiUrl}/api/v1/messages`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ IDs: Array.from(createdMailpitIds) }),
      });
    } catch {
      // Ignore Mailpit cleanup failures when container is already stopping.
    }
  }
  fs.rmSync(tempUploadsDir, { recursive: true, force: true });
  await pool.end();
});

describe("bookings routes & Mailpit delivery (AC-P0-5.2, AC-P0-4.3)", () => {
  it("allows multiple overlapping pending requests via cookie & bearer auth, emails the host via Mailpit, and hides private fields", async () => {
    const fixedNow = new Date("2027-07-01T12:00:00.000Z");
    const app = buildTestApp({ now: () => fixedNow });

    const host = await registerAccount(app, "bk-host-mp", "Clara Vance");
    const profileRes = await sendJson(
      app,
      "PATCH",
      "/api/v1/profile",
      { phone: SECRET_HOST_PHONE, bio: "Seattle superhost." },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(profileRes.status).toBe(200);

    const listing = await createHostListing(app, host.token, {
      title: `Soundview Studio ${runTag}`,
      nightly_price_cents: 15_000,
      cleaning_fee_cents: 5_000,
      min_nights: 2,
      max_guests: 4,
      cancellation_policy: "moderate",
    });

    const guest1 = await registerAccount(app, "bk-guest-cookie", "Devon Park");
    const guest2 = await registerAccount(app, "bk-guest-bearer", "Elena Rios");

    // Guest 1 books via Web HttpOnly session cookie with a guest note.
    const createRes1 = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: listing.id,
        check_in: "2027-07-10",
        check_out: "2027-07-12",
        guests_count: 2,
        guest_note: "  Arriving around 4 PM with carry-on luggage.  ",
      },
      { Cookie: guest1.cookie },
    );
    expect(createRes1.status).toBe(201);
    expect(createRes1.headers.get("cache-control")).toBe("no-store");
    const rawCreate1 = await createRes1.text();
    const body1 = JSON.parse(rawCreate1) as BookingRequestResponseDto;

    expect(body1.booking).toMatchObject({
      listing_id: listing.id,
      guest_id: guest1.userId,
      check_in: "2027-07-10",
      check_out: "2027-07-12",
      nights: 2,
      guests_count: 2,
      nightly_price_snapshot_cents: 15_000,
      cleaning_fee_snapshot_cents: 5_000,
      total_price_cents: 35_000,
      cancellation_policy_snapshot: "moderate",
      status: "pending",
      guest_note: "Arriving around 4 PM with carry-on luggage.",
      host_decline_reason: null,
      cancel_reason: null,
      cancel_penalty_type: null,
      cancel_penalty_cents: null,
      confirmed_at: null,
      cancelled_at: null,
      expires_at: "2027-07-02T12:00:00.000Z",
      listing: {
        id: listing.id,
        title: `Soundview Studio ${runTag}`,
        property_type: "apartment",
        city: "Seattle",
        neighborhood: "Belltown",
      },
      host: {
        id: host.userId,
        full_name: "Clara Vance",
        avatar_url: null,
      },
    });
    expect(body1.booking.listing.cover_photo_url).toMatch(/^\/uploads\/listings\//);

    // Guest 2 books the exact same overlapping dates via mobile Authorization: Bearer token.
    const createRes2 = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: listing.id,
        check_in: "2027-07-10",
        check_out: "2027-07-12",
        guests_count: 3,
        guest_note: "   ",
      },
      { Authorization: `Bearer ${guest2.token}` },
    );
    expect(createRes2.status).toBe(201);
    expect(createRes2.headers.get("cache-control")).toBe("no-store");
    const body2 = (await createRes2.json()) as BookingRequestResponseDto;
    expect(body2.booking.status).toBe("pending");
    expect(body2.booking.guest_note).toBeNull();
    expect(body2.booking.id).not.toBe(body1.booking.id);

    // Verify Mailpit received both host notification emails with key booking details.
    const delivered = await waitForMailpitMessages(host.email, 2);
    expect(delivered).toHaveLength(2);
    const guest1Mail = delivered.find((mail) => mail.Text.includes("Devon Park"));
    const guest2Mail = delivered.find((mail) => mail.Text.includes("Elena Rios"));
    expect(guest1Mail).toBeDefined();
    expect(guest2Mail).toBeDefined();
    expect(guest1Mail?.Subject).toContain(`Soundview Studio ${runTag}`);
    expect(guest1Mail?.Text).toContain("Jul 10, 2027 - Jul 12, 2027");
    expect(guest1Mail?.Text).toContain("$350");
    expect(guest1Mail?.Text).toContain("Arriving around 4 PM with carry-on luggage.");
    expect(guest2Mail?.Text).toContain("$350");

    // Verify strict privacy (AC-P0-4.3) across POST, GET /trips, GET /:id, and public listing detail
    // while authenticated as Guest 1 who owns a pending booking.
    const tripsRes = await app.request("/api/v1/bookings/trips", {
      headers: { Cookie: guest1.cookie },
    });
    expect(tripsRes.status).toBe(200);
    expect(tripsRes.headers.get("cache-control")).toBe("no-store");
    const rawTrips = await tripsRes.text();
    const tripsBody = JSON.parse(rawTrips) as GuestTripsResponseDto;
    expect(tripsBody.trips).toHaveLength(1);
    expect(tripsBody.trips[0]?.id).toBe(body1.booking.id);

    const detailRes = await app.request(`/api/v1/bookings/${body1.booking.id}`, {
      headers: { Authorization: `Bearer ${guest1.token}` },
    });
    expect(detailRes.status).toBe(200);
    expect(detailRes.headers.get("cache-control")).toBe("no-store");
    const rawDetail = await detailRes.text();
    const detailBody = JSON.parse(rawDetail) as BookingRequestResponseDto;
    expect(detailBody.booking.id).toBe(body1.booking.id);

    const publicListingRes = await app.request(`/api/v1/listings/${listing.id}`, {
      headers: { Cookie: guest1.cookie },
    });
    expect(publicListingRes.status).toBe(200);
    const rawPublicListing = await publicListingRes.text();

    for (const rawPayload of [rawCreate1, rawTrips, rawDetail, rawPublicListing]) {
      expect(rawPayload).not.toContain("full_address");
      expect(rawPayload).not.toContain("check_in_instructions");
      expect(rawPayload).not.toContain(SECRET_ADDRESS);
      expect(rawPayload).not.toContain(SECRET_CHECK_IN);
      expect(rawPayload).not.toContain(host.email);
      expect(rawPayload).not.toContain(SECRET_HOST_PHONE);
    }

    for (const container of [
      body1.booking as unknown as Record<string, unknown>,
      body1.booking.listing as unknown as Record<string, unknown>,
      body1.booking.host as unknown as Record<string, unknown>,
      tripsBody.trips[0] as unknown as Record<string, unknown>,
      tripsBody.trips[0]?.listing as unknown as Record<string, unknown>,
      tripsBody.trips[0]?.host as unknown as Record<string, unknown>,
      detailBody.booking.listing as unknown as Record<string, unknown>,
      detailBody.booking.host as unknown as Record<string, unknown>,
    ]) {
      expect("full_address" in container).toBe(false);
      expect("check_in_instructions" in container).toBe(false);
      expect("email" in container).toBe(false);
      expect("phone" in container).toBe(false);
    }
  });
});

describe("booking business validation & conflicts (AC-P0-5.4)", () => {
  it("enforces self-booking, publish status, past check-in, min_nights, max_guests, blocked dates, confirmed bookings, and half-open adjacency", async () => {
    const fixedNow = new Date("2027-08-01T00:00:00.000Z");
    const sentEmails: string[] = [];
    const app = buildTestApp({
      now: () => fixedNow,
      sendBookingRequestEmail: (params) => {
        sentEmails.push(params.bookingId);
        return Promise.resolve();
      },
    });

    const host = await registerAccount(app, "bk-host-rules", "Marcus Chen");
    const guest = await registerAccount(app, "bk-guest-rules", "Sora Takahashi");

    const publishedListing = await createHostListing(app, host.token, {
      title: `Rule Check Loft ${runTag}`,
      min_nights: 2,
      max_guests: 3,
      publish: true,
    });
    const draftListing = await createHostListing(app, host.token, {
      title: `Draft Loft ${runTag}`,
      publish: false,
    });
    const unlistedListing = await createHostListing(app, host.token, {
      title: `Unlisted Loft ${runTag}`,
      publish: true,
    });
    const unlistRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${unlistedListing.id}/status`,
      { status: "unlisted" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(unlistRes.status).toBe(200);

    // 404 for unknown listing
    const notFoundRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: randomUUID(),
        check_in: "2027-08-10",
        check_out: "2027-08-12",
        guests_count: 2,
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(notFoundRes.status).toBe(404);
    expect(((await notFoundRes.json()) as ErrorResponseBody).error.code).toBe("NOT_FOUND");

    // 403 self-booking
    const selfRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2027-08-10",
        check_out: "2027-08-12",
        guests_count: 2,
      },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(selfRes.status).toBe(403);
    expect(((await selfRes.json()) as ErrorResponseBody).error.code).toBe(
      "SELF_BOOKING_NOT_ALLOWED",
    );

    // 400 draft & unlisted listings
    for (const unbookableId of [draftListing.id, unlistedListing.id]) {
      const unbookableRes = await sendJson(
        app,
        "POST",
        "/api/v1/bookings",
        {
          listing_id: unbookableId,
          check_in: "2027-08-10",
          check_out: "2027-08-12",
          guests_count: 2,
        },
        { Authorization: `Bearer ${guest.token}` },
      );
      expect(unbookableRes.status).toBe(400);
      expect(((await unbookableRes.json()) as ErrorResponseBody).error.code).toBe(
        "LISTING_NOT_BOOKABLE",
      );
    }

    // 400 check_in today or past in UTC (fixedNow = 2027-08-01T00:00:00.000Z)
    for (const pastCheckIn of ["2027-08-01", "2027-07-31"]) {
      const pastRes = await sendJson(
        app,
        "POST",
        "/api/v1/bookings",
        {
          listing_id: publishedListing.id,
          check_in: pastCheckIn,
          check_out: "2027-08-05",
          guests_count: 2,
        },
        { Authorization: `Bearer ${guest.token}` },
      );
      expect(pastRes.status).toBe(400);
      expect(((await pastRes.json()) as ErrorResponseBody).error.code).toBe("CHECK_IN_IN_THE_PAST");
    }

    // 400 below min_nights
    const minNightsRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2027-08-10",
        check_out: "2027-08-11",
        guests_count: 2,
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(minNightsRes.status).toBe(400);
    const minNightsBody = (await minNightsRes.json()) as ErrorResponseBody;
    expect(minNightsBody.error.code).toBe("BELOW_MIN_NIGHTS");
    expect(minNightsBody.error.details).toEqual({ min_nights: 2, nights: 1 });

    // 400 exceeds max_guests
    const maxGuestsRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2027-08-10",
        check_out: "2027-08-12",
        guests_count: 4,
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(maxGuestsRes.status).toBe(400);
    const maxGuestsBody = (await maxGuestsRes.json()) as ErrorResponseBody;
    expect(maxGuestsBody.error.code).toBe("EXCEEDS_MAX_GUESTS");
    expect(maxGuestsBody.error.details).toEqual({ max_guests: 3, guests_count: 4 });

    // 400 validation errors (invalid body / malformed JSON)
    const badDatesRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2027-08-12",
        check_out: "2027-08-10",
        guests_count: 2,
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(badDatesRes.status).toBe(400);
    expect(((await badDatesRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    const badJsonRes = await sendJson(app, "POST", "/api/v1/bookings", "{not-json", {
      Authorization: `Bearer ${guest.token}`,
    });
    expect(badJsonRes.status).toBe(400);
    expect(((await badJsonRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    // 409 overlapping blocked_dates
    const blockRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${publishedListing.id}/calendar/blocked-dates`,
      { start_date: "2027-08-20", end_date: "2027-08-21", reason: "Maintenance" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(blockRes.status).toBe(200);

    const blockedConflictRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2027-08-19",
        check_out: "2027-08-22",
        guests_count: 2,
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(blockedConflictRes.status).toBe(409);
    const blockedConflictBody = (await blockedConflictRes.json()) as ErrorResponseBody;
    expect(blockedConflictBody.error.code).toBe("BOOKING_DATES_UNAVAILABLE");
    expect(blockedConflictBody.error.details).toEqual({
      unavailable_dates: ["2027-08-20", "2027-08-21"],
    });

    // Insert a real confirmed booking [2027-08-10, 2027-08-12) in PostgreSQL to verify defaultConfirmedDatesProvider.
    await db.insert(bookings).values({
      listingId: publishedListing.id,
      guestId: guest.userId,
      checkIn: "2027-08-10",
      checkOut: "2027-08-12",
      nights: 2,
      guestsCount: 2,
      nightlyPriceSnapshotCents: 15_000,
      cleaningFeeSnapshotCents: 5_000,
      totalPriceCents: 35_000,
      cancellationPolicySnapshot: "flexible",
      status: "confirmed",
      expiresAt: new Date("2027-08-02T00:00:00.000Z"),
      confirmedAt: new Date("2027-08-01T01:00:00.000Z"),
    });

    const confirmedConflictRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2027-08-11",
        check_out: "2027-08-14",
        guests_count: 2,
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(confirmedConflictRes.status).toBe(409);
    const confirmedConflictBody = (await confirmedConflictRes.json()) as ErrorResponseBody;
    expect(confirmedConflictBody.error.code).toBe("BOOKING_DATES_UNAVAILABLE");
    expect(confirmedConflictBody.error.details).toEqual({
      unavailable_dates: ["2027-08-11"],
    });

    // Half-open adjacency [2027-08-12, 2027-08-14) right after [10, 12) must succeed.
    const adjacentRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2027-08-12",
        check_out: "2027-08-14",
        guests_count: 2,
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(adjacentRes.status).toBe(201);
    expect(sentEmails).toHaveLength(1);
  });
});

describe("snapshot immutability (AC-P0-5.5), expires_at boundaries & access control", () => {
  it("preserves booking price and cancellation policy snapshots after host edits listing", async () => {
    let clock = new Date("2027-09-01T08:00:00.000Z");
    const app = buildTestApp({
      now: () => clock,
      sendBookingRequestEmail: () => Promise.resolve(),
    });

    const host = await registerAccount(app, "bk-host-snap", "Nadia Okafor");
    const guest = await registerAccount(app, "bk-guest-snap", "Liam Brooks");

    const listing = await createHostListing(app, host.token, {
      title: `Snapshot Villa ${runTag}`,
      nightly_price_cents: 12_000,
      cleaning_fee_cents: 3_000,
      min_nights: 1,
      cancellation_policy: "flexible",
    });

    const firstRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: listing.id,
        check_in: "2027-09-10",
        check_out: "2027-09-13",
        guests_count: 2,
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(firstRes.status).toBe(201);
    const firstBooking = ((await firstRes.json()) as BookingRequestResponseDto).booking;
    expect(firstBooking.nightly_price_snapshot_cents).toBe(12_000);
    expect(firstBooking.cleaning_fee_snapshot_cents).toBe(3_000);
    expect(firstBooking.total_price_cents).toBe(39_000);
    expect(firstBooking.cancellation_policy_snapshot).toBe("flexible");

    // Host raises prices and changes cancellation policy to strict.
    const patchRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${listing.id}`,
      {
        nightly_price_cents: 25_000,
        cleaning_fee_cents: 9_000,
        cancellation_policy: "strict",
      },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(patchRes.status).toBe(200);

    // Advance clock and create a second booking to verify newest-first trip ordering too.
    clock = new Date("2027-09-01T09:00:00.000Z");
    const secondRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: listing.id,
        check_in: "2027-09-20",
        check_out: "2027-09-22",
        guests_count: 1,
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(secondRes.status).toBe(201);
    const secondBooking = ((await secondRes.json()) as BookingRequestResponseDto).booking;

    const tripsRes = await app.request("/api/v1/bookings/trips", {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(tripsRes.status).toBe(200);
    const tripsBody = (await tripsRes.json()) as GuestTripsResponseDto;
    expect(tripsBody.trips.map((trip) => trip.id)).toEqual([secondBooking.id, firstBooking.id]);

    const firstTrip = tripsBody.trips[1];
    expect(firstTrip?.nightly_price_snapshot_cents).toBe(12_000);
    expect(firstTrip?.cleaning_fee_snapshot_cents).toBe(3_000);
    expect(firstTrip?.total_price_cents).toBe(39_000);
    expect(firstTrip?.cancellation_policy_snapshot).toBe("flexible");

    const detailRes = await app.request(`/api/v1/bookings/${firstBooking.id}`, {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as BookingRequestResponseDto;
    expect(detailBody.booking.nightly_price_snapshot_cents).toBe(12_000);
    expect(detailBody.booking.cleaning_fee_snapshot_cents).toBe(3_000);
    expect(detailBody.booking.total_price_cents).toBe(39_000);
    expect(detailBody.booking.cancellation_policy_snapshot).toBe("flexible");
  });

  it("caps expires_at at min(created_at + 24h, check_in 00:00:00Z)", async () => {
    let clock = new Date("2027-10-05T10:30:00.000Z");
    const app = buildTestApp({
      now: () => clock,
      sendBookingRequestEmail: () => Promise.resolve(),
    });

    const host = await registerAccount(app, "bk-host-exp", "Hannah Cho");
    const guest = await registerAccount(app, "bk-guest-exp", "Owen Reed");
    const listing = await createHostListing(app, host.token, {
      min_nights: 1,
    });

    // > 24h before check_in -> created_at + 24h
    const farRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: listing.id,
        check_in: "2027-10-10",
        check_out: "2027-10-11",
        guests_count: 1,
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(farRes.status).toBe(201);
    const farBooking = ((await farRes.json()) as BookingRequestResponseDto).booking;
    expect(farBooking.expires_at).toBe("2027-10-06T10:30:00.000Z");

    // < 24h before check_in -> check_in 00:00:00Z
    clock = new Date("2027-10-09T10:30:00.000Z");
    const nearRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: listing.id,
        check_in: "2027-10-10",
        check_out: "2027-10-11",
        guests_count: 1,
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(nearRes.status).toBe(201);
    const nearBooking = ((await nearRes.json()) as BookingRequestResponseDto).booking;
    expect(nearBooking.expires_at).toBe("2027-10-10T00:00:00.000Z");
  });

  it("enforces authentication, guest ownership, UUID validation, and 404 handling", async () => {
    const fixedNow = new Date("2027-11-01T12:00:00.000Z");
    const app = buildTestApp({
      now: () => fixedNow,
      sendBookingRequestEmail: () => Promise.resolve(),
    });

    // Unauthenticated callers receive 401 with Cache-Control: no-store
    const unauthPost = await sendJson(app, "POST", "/api/v1/bookings", {
      listing_id: randomUUID(),
      check_in: "2027-11-10",
      check_out: "2027-11-12",
      guests_count: 1,
    });
    expect(unauthPost.status).toBe(401);
    expect(unauthPost.headers.get("cache-control")).toBe("no-store");

    const unauthTrips = await app.request("/api/v1/bookings/trips");
    expect(unauthTrips.status).toBe(401);
    expect(unauthTrips.headers.get("cache-control")).toBe("no-store");

    const unauthDetail = await app.request(`/api/v1/bookings/${randomUUID()}`);
    expect(unauthDetail.status).toBe(401);
    expect(unauthDetail.headers.get("cache-control")).toBe("no-store");

    const host = await registerAccount(app, "bk-host-authz", "Victor Alvarez");
    const guest = await registerAccount(app, "bk-guest-authz", "Priya Nair");
    const otherGuest = await registerAccount(app, "bk-other-authz", "Samira Haddad");
    const listing = await createHostListing(app, host.token, {
      min_nights: 1,
    });

    const createRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: listing.id,
        check_in: "2027-11-10",
        check_out: "2027-11-12",
        guests_count: 1,
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(createRes.status).toBe(201);
    const created = ((await createRes.json()) as BookingRequestResponseDto).booking;

    // Invalid UUID -> 400
    const badIdRes = await app.request("/api/v1/bookings/not-a-valid-uuid", {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(badIdRes.status).toBe(400);
    expect(((await badIdRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    // Non-existent UUID -> 404
    const missingRes = await app.request(`/api/v1/bookings/${randomUUID()}`, {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(missingRes.status).toBe(404);
    expect(((await missingRes.json()) as ErrorResponseBody).error.code).toBe("NOT_FOUND");

    // Other guest or host -> 403 FORBIDDEN
    for (const token of [otherGuest.token, host.token]) {
      const forbiddenRes = await app.request(`/api/v1/bookings/${created.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(forbiddenRes.status).toBe(403);
      expect(((await forbiddenRes.json()) as ErrorResponseBody).error.code).toBe("FORBIDDEN");
    }

    // User with no bookings gets empty trips list
    const emptyTripsRes = await app.request("/api/v1/bookings/trips", {
      headers: { Authorization: `Bearer ${otherGuest.token}` },
    });
    expect(emptyTripsRes.status).toBe(200);
    expect((await emptyTripsRes.json()) as GuestTripsResponseDto).toEqual({ trips: [] });
  });
});

describe("PostgreSQL btree_gist exclusion constraint", () => {
  it("rejects overlapping confirmed bookings with SQLSTATE 23P01 while allowing adjacent ranges and overlapping pending bookings", async () => {
    const app = buildTestApp({ sendBookingRequestEmail: async () => {} });
    const host = await registerAccount(app, "bk-host-gist", "Tessa Lind");
    const guest1 = await registerAccount(app, "bk-guest-gist-1", "Caleb Ng");
    const guest2 = await registerAccount(app, "bk-guest-gist-2", "Mina Sato");
    const listing = await createHostListing(app, host.token, {
      min_nights: 1,
    });

    const baseValues = {
      listingId: listing.id,
      nights: 2,
      guestsCount: 2,
      nightlyPriceSnapshotCents: 15_000,
      cleaningFeeSnapshotCents: 5_000,
      totalPriceCents: 35_000,
      cancellationPolicySnapshot: "flexible" as const,
      expiresAt: new Date("2027-12-01T00:00:00.000Z"),
    };

    // Two overlapping pending bookings must both be permitted by the partial exclusion constraint.
    await db.insert(bookings).values([
      {
        ...baseValues,
        guestId: guest1.userId,
        checkIn: "2027-12-10",
        checkOut: "2027-12-12",
        status: "pending",
      },
      {
        ...baseValues,
        guestId: guest2.userId,
        checkIn: "2027-12-10",
        checkOut: "2027-12-12",
        status: "pending",
      },
    ]);

    // First confirmed booking [10, 12) succeeds.
    await db.insert(bookings).values({
      ...baseValues,
      guestId: guest1.userId,
      checkIn: "2027-12-10",
      checkOut: "2027-12-12",
      status: "confirmed",
      confirmedAt: new Date("2027-12-01T00:00:00.000Z"),
    });

    // Overlapping confirmed booking [11, 13) must fail at the database level with SQLSTATE 23P01.
    let capturedError: unknown = null;
    try {
      await db.insert(bookings).values({
        ...baseValues,
        guestId: guest2.userId,
        checkIn: "2027-12-11",
        checkOut: "2027-12-13",
        status: "confirmed",
        confirmedAt: new Date("2027-12-01T00:00:00.000Z"),
      });
    } catch (err) {
      capturedError = err;
    }
    expect(capturedError).not.toBeNull();
    expect(extractPgErrorCode(capturedError)).toBe("23P01");

    // Adjacent half-open confirmed booking [12, 14) must succeed.
    const [adjacent] = await db
      .insert(bookings)
      .values({
        ...baseValues,
        guestId: guest2.userId,
        checkIn: "2027-12-12",
        checkOut: "2027-12-14",
        status: "confirmed",
        confirmedAt: new Date("2027-12-01T00:00:00.000Z"),
      })
      .returning();
    expect(adjacent?.checkIn).toBe("2027-12-12");
    expect(adjacent?.checkOut).toBe("2027-12-14");
  });
});

describe("OpenAPI parity for bookings endpoints", () => {
  it("matches contracts/openapi.yaml paths, enums, and response object keys exactly", async () => {
    const doc = loadOpenApiContract();
    expect(doc.paths["/api/v1/bookings"]).toHaveProperty("post");
    expect(doc.paths["/api/v1/bookings/trips"]).toHaveProperty("get");
    expect(doc.paths["/api/v1/bookings/{bookingId}"]).toHaveProperty("get");

    expect(doc.components.schemas.BookingStatus.enum).toEqual([...BOOKING_STATUSES]);
    expect(doc.components.schemas.CancelPenaltyType.enum).toEqual([...CANCEL_PENALTY_TYPES]);

    const fixedNow = new Date("2028-01-01T12:00:00.000Z");
    const app = buildTestApp({
      now: () => fixedNow,
      sendBookingRequestEmail: () => Promise.resolve(),
    });
    const host = await registerAccount(app, "bk-host-oas", "Iris Novak");
    const guest = await registerAccount(app, "bk-guest-oas", "Noah Patel");
    const listing = await createHostListing(app, host.token, {
      min_nights: 1,
    });

    const createRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: listing.id,
        check_in: "2028-01-10",
        check_out: "2028-01-12",
        guests_count: 1,
        guest_note: "OpenAPI parity test",
      },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(createRes.status).toBe(201);
    const createBody = (await createRes.json()) as BookingRequestResponseDto;

    const tripsRes = await app.request("/api/v1/bookings/trips", {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(tripsRes.status).toBe(200);
    const tripsBody = (await tripsRes.json()) as GuestTripsResponseDto;

    const detailRes = await app.request(`/api/v1/bookings/${createBody.booking.id}`, {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as BookingRequestResponseDto;

    // Pending booking detail omits optional unlocked fields (full_address, check_in_instructions).
    const expectedDetailKeys = [...(doc.components.schemas.GuestBookingDetail.required ?? [])].sort();
    expect(expectedDetailKeys).not.toContain("full_address");
    expect(expectedDetailKeys).not.toContain("check_in_instructions");
    const expectedSummaryKeys = Object.keys(
      doc.components.schemas.GuestBookingSummary.properties ?? {},
    ).sort();
    const expectedListingKeys = Object.keys(
      doc.components.schemas.BookingListingSummary.properties ?? {},
    ).sort();
    const expectedHostKeys = Object.keys(
      doc.components.schemas.PublicListingHost.properties ?? {},
    ).sort();

    expect(Object.keys(createBody).sort()).toEqual(
      Object.keys(doc.components.schemas.BookingRequestResponse.properties ?? {}).sort(),
    );
    expect(Object.keys(tripsBody).sort()).toEqual(
      Object.keys(doc.components.schemas.GuestTripsResponse.properties ?? {}).sort(),
    );
    expect(Object.keys(createBody.booking).sort()).toEqual(expectedDetailKeys);
    expect(Object.keys(detailBody.booking).sort()).toEqual(expectedDetailKeys);
    expect(Object.keys(tripsBody.trips[0] ?? {}).sort()).toEqual(expectedSummaryKeys);
    expect(Object.keys(createBody.booking.listing).sort()).toEqual(expectedListingKeys);
    expect(Object.keys(tripsBody.trips[0]?.listing ?? {}).sort()).toEqual(expectedListingKeys);
    expect(Object.keys(createBody.booking.host).sort()).toEqual(expectedHostKeys);
    expect(Object.keys(tripsBody.trips[0]?.host ?? {}).sort()).toEqual(expectedHostKeys);
  });
});
