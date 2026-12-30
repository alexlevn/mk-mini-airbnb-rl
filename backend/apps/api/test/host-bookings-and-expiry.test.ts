import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  AUTO_DECLINE_OVERLAP_REASON,
  PG_EXCLUSION_VIOLATION_CODE,
  SESSION_COOKIE_NAME,
  parseConfig,
} from "@mini-airbnb/core";
import {
  bookings,
  createDbPool,
  extractPgErrorCode,
  pingDatabase,
  users,
} from "@mini-airbnb/db";
import { createApp } from "../src/app.js";
import type {
  BookingRequestResponseDto,
  GuestTripsResponseDto,
} from "../src/routes/bookings.js";
import type { HostCalendarMonthResponseDto } from "../src/routes/calendar.js";
import type {
  ConfirmHostBookingResponseDto,
  HostBookingResponseDto,
  HostBookingsResponseDto,
} from "../src/routes/host-bookings.js";
import type {
  NodeEnvMode,
  RunMaintenanceResponseDto,
} from "../src/routes/internal.js";
import type {
  HostListingDto,
  PublicListingDetailResponseDto,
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
      readonly BookingListingSummary: OpenApiSchemaObject;
      readonly BookingGuestSummary: OpenApiSchemaObject;
      readonly HostBookingDetail: OpenApiSchemaObject;
      readonly HostBookingsResponse: OpenApiSchemaObject;
      readonly HostBookingResponse: OpenApiSchemaObject;
      readonly ConfirmHostBookingResponse: OpenApiSchemaObject;
      readonly DeclineHostBookingRequest: OpenApiSchemaObject;
      readonly RunMaintenanceRequest: OpenApiSchemaObject;
      readonly RunMaintenanceResponse: OpenApiSchemaObject;
      readonly GuestBookingDetail: OpenApiSchemaObject;
      readonly PublicListingDetail: OpenApiSchemaObject;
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
// Pool size >= 6 so concurrent confirmation races exercise real parallel PostgreSQL connections.
const { pool, db } = createDbPool(config.testDatabaseUrl, { max: 6 });
const tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-airbnb-host-bookings-test-"));
const createdEmails: string[] = [];
const createdMailpitIds = new Set<string>();

const runTag = `hb${randomUUID().slice(0, 8)}`;
const SECRET_ADDRESS = `742 Cedar Harbor Way ${runTag}, Apt 9A`;
const SECRET_CHECK_IN = `Keypad code 9021# beside cedar door ${runTag}`;
const SECRET_GUEST_PHONE = "+1 206 555 0144";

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
    readonly nodeEnv?: NodeEnvMode;
  } = {},
) {
  return createApp({
    db,
    pingDb: () => pingDatabase(db),
    mailerConfig: { host: config.smtpHost, port: config.smtpPort },
    corsOrigins: config.corsOrigins,
    nodeEnv: options.nodeEnv ?? "test",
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
  method: "POST" | "PATCH",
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

async function createPublishedListing(
  app: ReturnType<typeof createApp>,
  hostToken: string,
  overrides: {
    readonly title?: string;
    readonly full_address?: string;
    readonly check_in_instructions?: string | null;
    readonly nightly_price_cents?: number;
    readonly cleaning_fee_cents?: number;
  } = {},
): Promise<HostListingDto> {
  const createRes = await sendJson(
    app,
    "POST",
    "/api/v1/host/listings",
    {
      title: overrides.title ?? `Cedar Cove Loft ${runTag}`,
      description: "Quiet cedar-trimmed loft overlooking the ferry pier.",
      property_type: "apartment",
      city: "Seattle",
      neighborhood: "Belltown",
      full_address: overrides.full_address ?? SECRET_ADDRESS,
      check_in_instructions:
        overrides.check_in_instructions === undefined
          ? SECRET_CHECK_IN
          : overrides.check_in_instructions,
      house_rules: "No smoking indoors.",
      max_guests: 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1.5,
      amenities: ["wifi", "kitchen", "ac"],
      nightly_price_cents: overrides.nightly_price_cents ?? 16_000,
      cleaning_fee_cents: overrides.cleaning_fee_cents ?? 4_000,
      min_nights: 2,
      cancellation_policy: "moderate",
    },
    { Authorization: `Bearer ${hostToken}` },
  );
  expect(createRes.status).toBe(201);
  const created = ((await createRes.json()) as { listing: HostListingDto }).listing;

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
  return ((await publishRes.json()) as { listing: HostListingDto }).listing;
}

async function createBooking(
  app: ReturnType<typeof createApp>,
  guestToken: string,
  listingId: string,
  checkIn: string,
  checkOut: string,
  guestNote = "Looking forward to staying!",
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
      guest_note: guestNote,
    },
    { Authorization: `Bearer ${guestToken}` },
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as BookingRequestResponseDto).booking;
}

async function listMailpitMessagesFor(recipientEmail: string): Promise<MailpitMessageSummary[]> {
  const target = recipientEmail.toLowerCase();
  const listRes = await fetch(`${config.mailpitApiUrl}/api/v1/messages?limit=100`);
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
        body: JSON.stringify({ ids: Array.from(createdMailpitIds) }),
      });
    } catch {
      // Best-effort Mailpit cleanup in tests.
    }
  }
  fs.rmSync(tempUploadsDir, { recursive: true, force: true });
  await pool.end();
});

describe("Host Bookings, Anti-Double-Booking, Address Unlock & Expiry Maintenance", () => {
  it("AC-P0-5.1: confirms a booking, sends Mailpit confirmation with address, and unlocks full_address & check_in_instructions only for host and confirmed guest", async () => {
    const now = new Date("2027-07-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => now });

    const host = await registerAccount(app, "p8-host-1", "Minh Host");
    const winningGuest = await registerAccount(app, "p8-guest-win", "Lana Traveler");
    const pendingGuest = await registerAccount(app, "p8-guest-pend", "Devon Pending");
    const declinedGuest = await registerAccount(app, "p8-guest-decl", "Mika Declined");
    const outsider = await registerAccount(app, "p8-outsider", "Sam Outsider");

    // Store private phone on winning guest to verify host booking payloads never leak it.
    const profilePatchRes = await sendJson(
      app,
      "PATCH",
      "/api/v1/profile",
      { phone: SECRET_GUEST_PHONE },
      { Authorization: `Bearer ${winningGuest.token}` },
    );
    expect(profilePatchRes.status).toBe(200);

    const listing = await createPublishedListing(app, host.token, {
      title: `AC51 Harbor Suite ${runTag}`,
    });
    const otherListing = await createPublishedListing(app, host.token, {
      title: `AC51 Other Suite ${runTag}`,
      full_address: `999 Separate Street ${runTag}`,
      check_in_instructions: `Separate keybox 1111 ${runTag}`,
    });

    const winningBooking = await createBooking(
      app,
      winningGuest.token,
      listing.id,
      "2027-08-01",
      "2027-08-03",
      "Arriving after 4 PM.",
    );
    const nonOverlappingPending = await createBooking(
      app,
      pendingGuest.token,
      listing.id,
      "2027-08-10",
      "2027-08-12",
    );
    const declinedBooking = await createBooking(
      app,
      declinedGuest.token,
      listing.id,
      "2027-08-20",
      "2027-08-22",
    );

    // Host manually declines declinedBooking before confirming winningBooking.
    const declineRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${declinedBooking.id}/decline`,
      { host_decline_reason: "Family stay on those dates." },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(declineRes.status).toBe(200);

    // Before confirmation: winningGuest cannot see full_address/check_in_instructions on booking or listing detail.
    for (const url of [`/api/v1/bookings/${winningBooking.id}`, `/api/v1/listings/${listing.id}?month=2027-08`]) {
      const preRes = await app.request(url, {
        headers: { Authorization: `Bearer ${winningGuest.token}` },
      });
      expect(preRes.status).toBe(200);
      const raw = await preRes.text();
      expect(raw).not.toContain("full_address");
      expect(raw).not.toContain("check_in_instructions");
      expect(raw).not.toContain(SECRET_ADDRESS);
      expect(raw).not.toContain(SECRET_CHECK_IN);
    }

    // Host confirms winningBooking.
    const confirmRes = await app.request(`/api/v1/host/bookings/${winningBooking.id}/confirm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.headers.get("cache-control")).toBe("no-store");
    const confirmRaw = await confirmRes.text();
    expect(confirmRaw).not.toContain(winningGuest.email);
    expect(confirmRaw).not.toContain(SECRET_GUEST_PHONE);
    const confirmBody = JSON.parse(confirmRaw) as ConfirmHostBookingResponseDto;
    expect(confirmBody.auto_declined_count).toBe(0);
    expect(confirmBody.booking.id).toBe(winningBooking.id);
    expect(confirmBody.booking.status).toBe("confirmed");
    expect(confirmBody.booking.confirmed_at).toBe(now.toISOString());
    expect(confirmBody.booking.guest).toEqual({
      id: winningGuest.userId,
      full_name: winningGuest.fullName,
      avatar_url: null,
    });

    // After confirmation: winningGuest sees unlocked address & check-in instructions via BOTH Bearer and Cookie.
    const guestAuthHeaders: ReadonlyArray<Record<string, string>> = [
      { Authorization: `Bearer ${winningGuest.token}` },
      { Cookie: winningGuest.cookie },
    ];
    for (const headers of guestAuthHeaders) {
      const bookingRes = await app.request(`/api/v1/bookings/${winningBooking.id}`, { headers });
      expect(bookingRes.status).toBe(200);
      expect(bookingRes.headers.get("cache-control")).toBe("no-store");
      const bookingBody = (await bookingRes.json()) as BookingRequestResponseDto;
      expect(bookingBody.booking.status).toBe("confirmed");
      expect(bookingBody.booking.full_address).toBe(SECRET_ADDRESS);
      expect(bookingBody.booking.check_in_instructions).toBe(SECRET_CHECK_IN);

      const listingRes = await app.request(`/api/v1/listings/${listing.id}?month=2027-08`, {
        headers,
      });
      expect(listingRes.status).toBe(200);
      const listingBody = (await listingRes.json()) as PublicListingDetailResponseDto;
      expect(listingBody.listing.full_address).toBe(SECRET_ADDRESS);
      expect(listingBody.listing.check_in_instructions).toBe(SECRET_CHECK_IN);
    }

    // Confirming on one listing must NOT unlock private address on another listing by the same host.
    const otherListingRes = await app.request(`/api/v1/listings/${otherListing.id}?month=2027-08`, {
      headers: { Authorization: `Bearer ${winningGuest.token}` },
    });
    expect(otherListingRes.status).toBe(200);
    const otherListingRaw = await otherListingRes.text();
    expect(otherListingRaw).not.toContain("full_address");
    expect(otherListingRaw).not.toContain("check_in_instructions");
    expect(otherListingRaw).not.toContain(`999 Separate Street ${runTag}`);

    // Trips list, public search, and quote NEVER leak private address even for the confirmed guest.
    const tripsRes = await app.request("/api/v1/bookings/trips", {
      headers: { Authorization: `Bearer ${winningGuest.token}` },
    });
    expect(tripsRes.status).toBe(200);
    const tripsRaw = await tripsRes.text();
    expect(tripsRaw).not.toContain("full_address");
    expect(tripsRaw).not.toContain("check_in_instructions");
    expect(tripsRaw).not.toContain(SECRET_ADDRESS);
    expect(tripsRaw).not.toContain(SECRET_CHECK_IN);
    const tripsBody = JSON.parse(tripsRaw) as GuestTripsResponseDto;
    expect(tripsBody.trips[0]?.status).toBe("confirmed");

    const searchRes = await app.request(`/api/v1/listings?q=${encodeURIComponent(`AC51 Harbor Suite ${runTag}`)}`, {
      headers: { Authorization: `Bearer ${winningGuest.token}` },
    });
    expect(searchRes.status).toBe(200);
    const searchRaw = await searchRes.text();
    expect(searchRaw).not.toContain("full_address");
    expect(searchRaw).not.toContain("check_in_instructions");

    // Anonymous, outsider, pendingGuest, and declinedGuest NEVER see full_address or check_in_instructions.
    const lockedCallers: ReadonlyArray<readonly [string, Record<string, string>]> = [
      ["anonymous", {}],
      ["outsider", { Authorization: `Bearer ${outsider.token}` }],
      ["pending guest", { Authorization: `Bearer ${pendingGuest.token}` }],
      ["declined guest", { Authorization: `Bearer ${declinedGuest.token}` }],
    ];
    for (const [label, headers] of lockedCallers) {
      const res = await app.request(`/api/v1/listings/${listing.id}?month=2027-08`, { headers });
      expect(res.status, `Listing detail failed for ${label}`).toBe(200);
      const raw = await res.text();
      expect(raw, `${label} must not see full_address`).not.toContain("full_address");
      expect(raw, `${label} must not see check_in_instructions`).not.toContain(
        "check_in_instructions",
      );
      expect(raw).not.toContain(SECRET_ADDRESS);
      expect(raw).not.toContain(SECRET_CHECK_IN);
    }

    // Pending & declined booking detail payloads also omit private access keys.
    for (const [bookingId, token] of [
      [nonOverlappingPending.id, pendingGuest.token],
      [declinedBooking.id, declinedGuest.token],
    ] as const) {
      const res = await app.request(`/api/v1/bookings/${bookingId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(200);
      const raw = await res.text();
      expect(raw).not.toContain("full_address");
      expect(raw).not.toContain("check_in_instructions");
    }

    // Mailpit receives confirmation email for winningGuest containing address, instructions & trip URL.
    const confirmedEmails = await waitForMailpitMessages(winningGuest.email, 1);
    const email = confirmedEmails[0];
    expect(email).toBeDefined();
    expect(email?.Subject).toContain("Booking confirmed");
    expect(email?.Text).toContain(SECRET_ADDRESS);
    expect(email?.Text).toContain(SECRET_CHECK_IN);
    expect(email?.Text).toContain(`/trips/${winningBooking.id}`);
    expect(email?.HTML).toContain(SECRET_ADDRESS);
    expect(email?.HTML).toContain(SECRET_CHECK_IN);
  });

  it("AC-P0-5.2: handles concurrent confirmations atomically (1 wins 200, 1 gets 409 BOOKING_CONFLICT), auto-declines overlapping pending requests with Mailpit emails, and enforces 23P01 at PostgreSQL level", async () => {
    const now = new Date("2027-07-02T12:00:00.000Z");
    const app = buildTestApp({ now: () => now });

    const host = await registerAccount(app, "p8-host-race", "Elena Host");
    const guestA = await registerAccount(app, "p8-guest-a", "Guest Alpha");
    const guestB = await registerAccount(app, "p8-guest-b", "Guest Beta");
    const listing = await createPublishedListing(app, host.token, {
      title: `AC52 Race Loft ${runTag}`,
    });

    const bookingA = await createBooking(app, guestA.token, listing.id, "2027-08-10", "2027-08-12");
    const bookingB = await createBooking(app, guestB.token, listing.id, "2027-08-10", "2027-08-12");

    // Fire two overlapping confirmations concurrently against real Postgres pool.
    const [resA, resB] = await Promise.all([
      app.request(`/api/v1/host/bookings/${bookingA.id}/confirm`, {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}` },
      }),
      app.request(`/api/v1/host/bookings/${bookingB.id}/confirm`, {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}` },
      }),
    ]);

    const outcomes = [
      { id: bookingA.id, guest: guestA, status: resA.status, body: await resA.json() },
      { id: bookingB.id, guest: guestB, status: resB.status, body: await resB.json() },
    ];
    const winners = outcomes.filter((o) => o.status === 200);
    const losers = outcomes.filter((o) => o.status === 409);

    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);

    const winner = winners[0]!;
    const loser = losers[0]!;
    const winnerBody = winner.body as ConfirmHostBookingResponseDto;
    const loserBody = loser.body as ErrorResponseBody;

    expect(winnerBody.booking.status).toBe("confirmed");
    expect(winnerBody.auto_declined_count).toBe(1);
    expect(loserBody.error.code).toBe("BOOKING_CONFLICT");

    // Inspect PostgreSQL rows directly: exactly 1 confirmed, 1 auto-declined.
    const persisted = await db
      .select()
      .from(bookings)
      .where(inArray(bookings.id, [bookingA.id, bookingB.id]));
    expect(persisted).toHaveLength(2);
    const confirmedRow = persisted.find((r) => r.status === "confirmed");
    const declinedRow = persisted.find((r) => r.status === "declined");
    expect(confirmedRow?.id).toBe(winner.id);
    expect(declinedRow?.id).toBe(loser.id);
    expect(declinedRow?.hostDeclineReason).toBe(AUTO_DECLINE_OVERLAP_REASON);

    // Mailpit: winning guest got confirmation, losing guest got auto-decline notification.
    const winnerEmails = await waitForMailpitMessages(winner.guest.email, 1);
    expect(winnerEmails[0]?.Subject).toContain("Booking confirmed");
    expect(winnerEmails[0]?.Text).toContain(SECRET_ADDRESS);

    const loserEmails = await waitForMailpitMessages(loser.guest.email, 1);
    expect(loserEmails[0]?.Subject).toContain("Booking request declined");
    expect(loserEmails[0]?.Text).toContain(AUTO_DECLINE_OVERLAP_REASON);

    // Sequential confirmation auto-declines overlapping pending request while leaving adjacent [13, 15) untouched.
    const guestD = await registerAccount(app, "p8-guest-d", "Guest Delta");
    const guestE = await registerAccount(app, "p8-guest-e", "Guest Echo");
    const guestF = await registerAccount(app, "p8-guest-f", "Guest Foxtrot");
    const bookingD = await createBooking(app, guestD.token, listing.id, "2027-09-10", "2027-09-13");
    const bookingE = await createBooking(app, guestE.token, listing.id, "2027-09-11", "2027-09-14");
    const bookingF = await createBooking(app, guestF.token, listing.id, "2027-09-13", "2027-09-15");

    const seqConfirmRes = await app.request(`/api/v1/host/bookings/${bookingD.id}/confirm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(seqConfirmRes.status).toBe(200);
    const seqConfirmBody = (await seqConfirmRes.json()) as ConfirmHostBookingResponseDto;
    expect(seqConfirmBody.auto_declined_count).toBe(1);

    const checkE = await app.request(`/api/v1/host/bookings/${bookingE.id}`, {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(checkE.status).toBe(200);
    const bodyE = (await checkE.json()) as HostBookingResponseDto;
    expect(bodyE.booking.status).toBe("declined");
    expect(bodyE.booking.host_decline_reason).toBe(AUTO_DECLINE_OVERLAP_REASON);

    const checkF = await app.request(`/api/v1/host/bookings/${bookingF.id}`, {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(checkF.status).toBe(200);
    const bodyF = (await checkF.json()) as HostBookingResponseDto;
    expect(bodyF.booking.status).toBe("pending");

    // Direct PostgreSQL exclusion constraint guard (23P01) still fires if a second overlapping confirmed row is forced.
    let capturedPgErrorCode: string | undefined;
    try {
      await db.insert(bookings).values({
        listingId: listing.id,
        guestId: guestE.userId,
        checkIn: "2027-08-11",
        checkOut: "2027-08-13",
        nights: 2,
        guestsCount: 1,
        nightlyPriceSnapshotCents: 16_000,
        cleaningFeeSnapshotCents: 4_000,
        totalPriceCents: 36_000,
        cancellationPolicySnapshot: "moderate",
        status: "confirmed",
        expiresAt: new Date("2027-07-03T12:00:00.000Z"),
        confirmedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    } catch (err) {
      capturedPgErrorCode = extractPgErrorCode(err);
    }
    expect(capturedPgErrorCode).toBe(PG_EXCLUSION_VIOLATION_CODE);
  });

  it("AC-P0-5.3 + AC-P0-3.2: enforces half-open [check_in, check_out) search/booking boundaries and protects real confirmed nights on host calendar", async () => {
    const now = new Date("2027-07-03T09:00:00.000Z");
    const app = buildTestApp({ now: () => now });

    const host = await registerAccount(app, "p8-host-cal", "Kenji Host");
    const guest1 = await registerAccount(app, "p8-guest-cal1", "Nora First");
    const guest2 = await registerAccount(app, "p8-guest-cal2", "Omar Adjacent");
    const listingTitle = `AC53 Boundary Cabin ${runTag}`;
    const listing = await createPublishedListing(app, host.token, { title: listingTitle });

    const firstBooking = await createBooking(
      app,
      guest1.token,
      listing.id,
      "2027-08-10",
      "2027-08-12",
    );
    const confirmFirstRes = await app.request(`/api/v1/host/bookings/${firstBooking.id}/confirm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(confirmFirstRes.status).toBe(200);

    // AC-P0-3.2: Host calendar marks Aug 10 & 11 as confirmed, Aug 12 as available.
    const calRes = await app.request(
      `/api/v1/host/listings/${listing.id}/calendar?month=2027-08`,
      { headers: { Authorization: `Bearer ${host.token}` } },
    );
    expect(calRes.status).toBe(200);
    const calBody = (await calRes.json()) as HostCalendarMonthResponseDto;
    const day10 = calBody.days.find((d) => d.date === "2027-08-10");
    const day11 = calBody.days.find((d) => d.date === "2027-08-11");
    const day12 = calBody.days.find((d) => d.date === "2027-08-12");
    expect(day10?.status).toBe("confirmed");
    expect(day11?.status).toBe("confirmed");
    expect(day12?.status).toBe("available");

    // Blocking or unblocking a confirmed date returns 409 CALENDAR_DATE_CONFIRMED and does not mutate calendar.
    const blockConflictRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${listing.id}/calendar/blocked-dates`,
      { start_date: "2027-08-10", end_date: "2027-08-12", reason: "Try overwrite confirmed" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(blockConflictRes.status).toBe(409);
    const blockConflictBody = (await blockConflictRes.json()) as ErrorResponseBody;
    expect(blockConflictBody.error.code).toBe("CALENDAR_DATE_CONFIRMED");

    const unblockConflictRes = await app.request(
      `/api/v1/host/listings/${listing.id}/calendar/blocked-dates?start_date=2027-08-11&end_date=2027-08-11`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${host.token}` },
      },
    );
    expect(unblockConflictRes.status).toBe(409);
    const unblockConflictBody = (await unblockConflictRes.json()) as ErrorResponseBody;
    expect(unblockConflictBody.error.code).toBe("CALENDAR_DATE_CONFIRMED");

    // Verify Aug 12 was not partially mutated by the rejected block attempt.
    const calAfterConflictRes = await app.request(
      `/api/v1/host/listings/${listing.id}/calendar?month=2027-08`,
      { headers: { Authorization: `Bearer ${host.token}` } },
    );
    expect(calAfterConflictRes.status).toBe(200);
    const calAfterConflictBody = (await calAfterConflictRes.json()) as HostCalendarMonthResponseDto;
    expect(calAfterConflictBody.days.find((d) => d.date === "2027-08-12")?.status).toBe("available");

    // Blocking and unblocking check-out day Aug 12 succeeds because [10, 12) is half-open.
    const blockDay12Res = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${listing.id}/calendar/blocked-dates`,
      { start_date: "2027-08-12", end_date: "2027-08-12", reason: "Turnover cleaning" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(blockDay12Res.status).toBe(200);

    const unblockDay12Res = await app.request(
      `/api/v1/host/listings/${listing.id}/calendar/blocked-dates?start_date=2027-08-12&end_date=2027-08-12`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${host.token}` },
      },
    );
    expect(unblockDay12Res.status).toBe(200);

    // AC-P0-5.3: Public search excludes [10, 12) and includes [12, 14).
    const overlapSearchRes = await app.request(
      `/api/v1/listings?q=${encodeURIComponent(listingTitle)}&check_in=2027-08-10&check_out=2027-08-12`,
    );
    expect(overlapSearchRes.status).toBe(200);
    const overlapSearchBody = (await overlapSearchRes.json()) as {
      listings: PublicListingSummaryDto[];
    };
    expect(overlapSearchBody.listings.map((l) => l.id)).not.toContain(listing.id);

    const adjacentSearchRes = await app.request(
      `/api/v1/listings?q=${encodeURIComponent(listingTitle)}&check_in=2027-08-12&check_out=2027-08-14`,
    );
    expect(adjacentSearchRes.status).toBe(200);
    const adjacentSearchBody = (await adjacentSearchRes.json()) as {
      listings: PublicListingSummaryDto[];
    };
    expect(adjacentSearchBody.listings.map((l) => l.id)).toContain(listing.id);

    // Public detail calendar contains 10 and 11, NOT 12.
    const detailRes = await app.request(`/api/v1/listings/${listing.id}?month=2027-08`);
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as PublicListingDetailResponseDto;
    expect(detailBody.calendar.unavailable_dates).toEqual(["2027-08-10", "2027-08-11"]);

    // Guest 2 books [12, 14); verify blocked-date check during confirm then unblock and confirm successfully.
    const adjacentBooking = await createBooking(
      app,
      guest2.token,
      listing.id,
      "2027-08-12",
      "2027-08-14",
    );

    const reblockDay12Res = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${listing.id}/calendar/blocked-dates`,
      { start_date: "2027-08-12", end_date: "2027-08-12" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(reblockDay12Res.status).toBe(200);

    const blockedConfirmRes = await app.request(
      `/api/v1/host/bookings/${adjacentBooking.id}/confirm`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}` },
      },
    );
    expect(blockedConfirmRes.status).toBe(409);
    const blockedConfirmBody = (await blockedConfirmRes.json()) as ErrorResponseBody;
    expect(blockedConfirmBody.error.code).toBe("BOOKING_DATES_UNAVAILABLE");
    expect(blockedConfirmBody.error.details.unavailable_dates).toEqual(["2027-08-12"]);

    const clearDay12Res = await app.request(
      `/api/v1/host/listings/${listing.id}/calendar/blocked-dates?start_date=2027-08-12&end_date=2027-08-12`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${host.token}` },
      },
    );
    expect(clearDay12Res.status).toBe(200);

    const confirmAdjacentRes = await app.request(
      `/api/v1/host/bookings/${adjacentBooking.id}/confirm`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}` },
      },
    );
    expect(confirmAdjacentRes.status).toBe(200);
    const confirmAdjacentBody = (await confirmAdjacentRes.json()) as ConfirmHostBookingResponseDto;
    expect(confirmAdjacentBody.booking.status).toBe("confirmed");
  });

  it("AC-P0-5.6: expires overdue pending bookings idempotently via /internal/run-maintenance, enforces inline expiry guards, sends Mailpit emails, and honors NODE_ENV rules", async () => {
    const t0 = new Date("2027-07-10T08:00:00.000Z");
    const tPlus24h = new Date("2027-07-11T08:00:00.000Z");
    const tPlus25h = new Date("2027-07-11T09:00:00.000Z");
    const tPlus49h = new Date("2027-07-12T09:00:00.000Z");

    const appT0 = buildTestApp({ now: () => t0, nodeEnv: "test" });
    const appT24 = buildTestApp({ now: () => tPlus24h, nodeEnv: "test" });
    const appT49 = buildTestApp({ now: () => tPlus49h, nodeEnv: "test" });

    const host = await registerAccount(appT0, "p8-host-exp", "Hana Host");
    const guest1 = await registerAccount(appT0, "p8-guest-exp1", "Guest One");
    const guest2 = await registerAccount(appT0, "p8-guest-exp2", "Guest Two");
    const guest3 = await registerAccount(appT0, "p8-guest-exp3", "Guest Three");
    const listing = await createPublishedListing(appT0, host.token, {
      title: `AC56 Expiry Loft ${runTag}`,
    });

    // Booking 1 expires at T0 + 24h; Booking 2 & 3 created at T0 + 24h expire at T0 + 48h.
    const booking1 = await createBooking(appT0, guest1.token, listing.id, "2027-08-01", "2027-08-03");
    const booking2 = await createBooking(appT24, guest2.token, listing.id, "2027-08-05", "2027-08-07");
    const booking3 = await createBooking(appT24, guest3.token, listing.id, "2027-08-09", "2027-08-11");

    // Run maintenance at T0 + 25h scoped to this test listing so shared test DB rows cannot skew counts.
    const maint1Res = await sendJson(appT0, "POST", "/api/v1/internal/run-maintenance", {
      now: tPlus25h.toISOString(),
      listing_id: listing.id,
    });
    expect(maint1Res.status).toBe(200);
    expect(maint1Res.headers.get("cache-control")).toBe("no-store");
    const maint1Body = (await maint1Res.json()) as RunMaintenanceResponseDto;
    expect(maint1Body.expired_count).toBe(1);
    expect(maint1Body.completed_count).toBe(0);
    expect(maint1Body.ran_at).toBe(tPlus25h.toISOString());

    // Idempotent second run at the same timestamp expires 0 bookings.
    const maint2Res = await sendJson(appT0, "POST", "/api/v1/internal/run-maintenance", {
      now: tPlus25h.toISOString(),
      listing_id: listing.id,
    });
    expect(maint2Res.status).toBe(200);
    const maint2Body = (await maint2Res.json()) as RunMaintenanceResponseDto;
    expect(maint2Body.expired_count).toBe(0);
    expect(maint2Body.completed_count).toBe(0);

    // Booking 1 is expired; Booking 2 stays pending.
    const b1Check = await appT0.request(`/api/v1/host/bookings/${booking1.id}`, {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(((await b1Check.json()) as HostBookingResponseDto).booking.status).toBe("expired");

    // Expired booking must keep full_address & check_in_instructions locked on both booking and listing detail.
    for (const url of [
      `/api/v1/bookings/${booking1.id}`,
      `/api/v1/listings/${listing.id}?month=2027-08`,
    ]) {
      const lockedRes = await appT0.request(url, {
        headers: { Authorization: `Bearer ${guest1.token}` },
      });
      expect(lockedRes.status).toBe(200);
      const lockedRaw = await lockedRes.text();
      expect(lockedRaw).not.toContain("full_address");
      expect(lockedRaw).not.toContain("check_in_instructions");
      expect(lockedRaw).not.toContain(SECRET_ADDRESS);
      expect(lockedRaw).not.toContain(SECRET_CHECK_IN);
    }

    const b2Check = await appT0.request(`/api/v1/host/bookings/${booking2.id}`, {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(((await b2Check.json()) as HostBookingResponseDto).booking.status).toBe("pending");

    // Mailpit has 1 expiry email for guest1.
    const guest1Emails = await waitForMailpitMessages(guest1.email, 1);
    expect(guest1Emails).toHaveLength(1);
    expect(guest1Emails[0]?.Subject).toContain("Booking request expired");
    expect(guest1Emails[0]?.Text).toContain(`/trips/${booking1.id}`);

    // Host trying to confirm or decline already-expired booking1 gets 409 BOOKING_EXPIRED with no duplicate email.
    for (const action of ["confirm", "decline"] as const) {
      const res = await appT0.request(`/api/v1/host/bookings/${booking1.id}/${action}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}` },
      });
      expect(res.status).toBe(409);
      const body = (await res.json()) as ErrorResponseBody;
      expect(body.error.code).toBe("BOOKING_EXPIRED");
    }
    const guest1MessagesAfter = await listMailpitMessagesFor(guest1.email);
    expect(guest1MessagesAfter).toHaveLength(1);

    // Inline expiry guard on confirm: booking2 is still pending at T0 + 49h, confirm flips it to expired + emails guest2.
    const inlineConfirmRes = await appT49.request(`/api/v1/host/bookings/${booking2.id}/confirm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(inlineConfirmRes.status).toBe(409);
    expect(((await inlineConfirmRes.json()) as ErrorResponseBody).error.code).toBe(
      "BOOKING_EXPIRED",
    );
    const b2AfterInline = await appT49.request(`/api/v1/host/bookings/${booking2.id}`, {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(((await b2AfterInline.json()) as HostBookingResponseDto).booking.status).toBe("expired");
    const guest2Emails = await waitForMailpitMessages(guest2.email, 1);
    expect(guest2Emails[0]?.Subject).toContain("Booking request expired");

    // Inline expiry guard on decline: booking3 is still pending at T0 + 49h, decline flips it to expired + emails guest3.
    const inlineDeclineRes = await appT49.request(`/api/v1/host/bookings/${booking3.id}/decline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(inlineDeclineRes.status).toBe(409);
    expect(((await inlineDeclineRes.json()) as ErrorResponseBody).error.code).toBe(
      "BOOKING_EXPIRED",
    );
    const guest3Emails = await waitForMailpitMessages(guest3.email, 1);
    expect(guest3Emails[0]?.Subject).toContain("Booking request expired");

    // Environment guards on /api/v1/internal/run-maintenance.
    const prodApp = buildTestApp({ now: () => t0, nodeEnv: "production" });
    const prodRes = await prodApp.request("/api/v1/internal/run-maintenance", { method: "POST" });
    expect(prodRes.status).toBe(404);
    expect(((await prodRes.json()) as ErrorResponseBody).error.code).toBe("NOT_FOUND");

    const devApp = buildTestApp({ now: () => t0, nodeEnv: "development" });
    const devOverrideRes = await sendJson(devApp, "POST", "/api/v1/internal/run-maintenance", {
      now: tPlus25h.toISOString(),
    });
    expect(devOverrideRes.status).toBe(400);
    expect(((await devOverrideRes.json()) as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );

    // Empty body in development mode succeeds.
    const devEmptyRes = await devApp.request("/api/v1/internal/run-maintenance", {
      method: "POST",
    });
    expect(devEmptyRes.status).toBe(200);

    // Malformed JSON and invalid ISO timestamp return 400 VALIDATION_ERROR.
    const badJsonRes = await sendJson(appT0, "POST", "/api/v1/internal/run-maintenance", "{bad");
    expect(badJsonRes.status).toBe(400);
    expect(((await badJsonRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    const badIsoRes = await sendJson(appT0, "POST", "/api/v1/internal/run-maintenance", {
      now: "2027-07-11",
    });
    expect(badIsoRes.status).toBe(400);
    expect(((await badIsoRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    // Oversized body (> 1 MiB) is rejected with 413 PAYLOAD_TOO_LARGE before JSON parsing.
    const oversizedMaintRes = await appT0.request("/api/v1/internal/run-maintenance", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(2 * 1024 * 1024),
      },
      body: "{}",
    });
    expect(oversizedMaintRes.status).toBe(413);
    expect(((await oversizedMaintRes.json()) as ErrorResponseBody).error.code).toBe(
      "PAYLOAD_TOO_LARGE",
    );
  });

  it("supports manual decline with/without reason, status filtering, strict 401/403/404/409 guards, and OpenAPI schema parity", async () => {
    const t1 = new Date("2027-07-04T10:00:00.000Z");
    const t2 = new Date("2027-07-04T10:05:00.000Z");
    let currentTime = t1;
    const app = buildTestApp({ now: () => currentTime });

    const host = await registerAccount(app, "p8-host-auth", "Sora Host");
    const otherHost = await registerAccount(app, "p8-host-other", "Other Host");
    const guestA = await registerAccount(app, "p8-guest-decl1", "Guest Reason");
    const guestB = await registerAccount(app, "p8-guest-decl2", "Guest Empty");
    const listing = await createPublishedListing(app, host.token, {
      title: `Authz Loft ${runTag}`,
    });

    const booking1 = await createBooking(app, guestA.token, listing.id, "2027-08-01", "2027-08-03");
    currentTime = t2;
    const booking2 = await createBooking(app, guestB.token, listing.id, "2027-08-05", "2027-08-07");

    // 401 Unauthorized without credentials across all 4 host booking routes.
    for (const [method, url] of [
      ["GET", "/api/v1/host/bookings"],
      ["GET", `/api/v1/host/bookings/${booking1.id}`],
      ["POST", `/api/v1/host/bookings/${booking1.id}/confirm`],
      ["POST", `/api/v1/host/bookings/${booking1.id}/decline`],
    ] as const) {
      const res = await app.request(url, { method });
      expect(res.status, `Expected 401 for ${method} ${url}`).toBe(401);
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");
    }

    // 400 Validation error on invalid UUID & invalid status query.
    const badStatusRes = await app.request("/api/v1/host/bookings?status=bogus", {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(badStatusRes.status).toBe(400);
    expect(((await badStatusRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    for (const [method, url] of [
      ["GET", "/api/v1/host/bookings/not-a-uuid"],
      ["POST", "/api/v1/host/bookings/not-a-uuid/confirm"],
      ["POST", "/api/v1/host/bookings/not-a-uuid/decline"],
    ] as const) {
      const res = await app.request(url, {
        method,
        headers: { Authorization: `Bearer ${host.token}` },
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
    }

    // 404 Not found on random UUID.
    const missingId = randomUUID();
    for (const [method, url] of [
      ["GET", `/api/v1/host/bookings/${missingId}`],
      ["POST", `/api/v1/host/bookings/${missingId}/confirm`],
      ["POST", `/api/v1/host/bookings/${missingId}/decline`],
    ] as const) {
      const res = await app.request(url, {
        method,
        headers: { Authorization: `Bearer ${host.token}` },
      });
      expect(res.status).toBe(404);
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("NOT_FOUND");
    }

    // 403 Forbidden for another host or the booking's own guest.
    for (const callerToken of [otherHost.token, guestA.token]) {
      for (const [method, url] of [
        ["GET", `/api/v1/host/bookings/${booking1.id}`],
        ["POST", `/api/v1/host/bookings/${booking1.id}/confirm`],
        ["POST", `/api/v1/host/bookings/${booking1.id}/decline`],
      ] as const) {
        const res = await app.request(url, {
          method,
          headers: { Authorization: `Bearer ${callerToken}` },
        });
        expect(res.status, `Expected 403 for ${method} ${url}`).toBe(403);
        expect(((await res.json()) as ErrorResponseBody).error.code).toBe("FORBIDDEN");
      }
    }

    // List ordered newest first (booking2 then booking1).
    const listAllRes = await app.request("/api/v1/host/bookings", {
      headers: { Cookie: host.cookie },
    });
    expect(listAllRes.status).toBe(200);
    expect(listAllRes.headers.get("cache-control")).toBe("no-store");
    const listAllBody = (await listAllRes.json()) as HostBookingsResponseDto;
    expect(listAllBody.bookings.map((b) => b.id)).toEqual([booking2.id, booking1.id]);

    // Decline booking1 with overly long reason (> 500 chars) returns 400 VALIDATION_ERROR.
    const longReasonRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${booking1.id}/decline`,
      { host_decline_reason: "x".repeat(501) },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(longReasonRes.status).toBe(400);
    expect(((await longReasonRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    // Decline booking1 with explicit reason.
    const declineWithReasonRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${booking1.id}/decline`,
      { host_decline_reason: "Scheduled plumbing inspection." },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(declineWithReasonRes.status).toBe(200);
    const declineWithReasonBody = (await declineWithReasonRes.json()) as HostBookingResponseDto;
    expect(declineWithReasonBody.booking.status).toBe("declined");
    expect(declineWithReasonBody.booking.host_decline_reason).toBe(
      "Scheduled plumbing inspection.",
    );

    const guestAEmails = await waitForMailpitMessages(guestA.email, 1);
    expect(guestAEmails[0]?.Text).toContain("Scheduled plumbing inspection.");

    // Re-declining or confirming an already declined booking returns 409 BOOKING_INVALID_STATE.
    for (const action of ["confirm", "decline"] as const) {
      const res = await app.request(`/api/v1/host/bookings/${booking1.id}/${action}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}` },
      });
      expect(res.status).toBe(409);
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("BOOKING_INVALID_STATE");
    }

    // Filter ?status=pending returns only booking2; ?status=declined returns only booking1.
    const pendingListRes = await app.request("/api/v1/host/bookings?status=pending", {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(pendingListRes.status).toBe(200);
    const pendingListBody = (await pendingListRes.json()) as HostBookingsResponseDto;
    expect(pendingListBody.bookings.map((b) => b.id)).toEqual([booking2.id]);

    const declinedListRes = await app.request("/api/v1/host/bookings?status=declined", {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(declinedListRes.status).toBe(200);
    const declinedListBody = (await declinedListRes.json()) as HostBookingsResponseDto;
    expect(declinedListBody.bookings.map((b) => b.id)).toEqual([booking1.id]);

    // Decline booking2 with completely empty request body (no Content-Type / empty payload).
    const declineEmptyRes = await app.request(`/api/v1/host/bookings/${booking2.id}/decline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(declineEmptyRes.status).toBe(200);
    const declineEmptyBody = (await declineEmptyRes.json()) as HostBookingResponseDto;
    expect(declineEmptyBody.booking.status).toBe("declined");
    expect(declineEmptyBody.booking.host_decline_reason).toBeNull();
    const guestBEmails = await waitForMailpitMessages(guestB.email, 1);
    expect(guestBEmails[0]?.Subject).toContain("Booking request declined");

    // OpenAPI parity for all host booking endpoints & schemas.
    const contract = loadOpenApiContract();
    expect(contract.paths["/api/v1/host/bookings"]).toBeDefined();
    expect(contract.paths["/api/v1/host/bookings/{bookingId}"]).toBeDefined();
    expect(contract.paths["/api/v1/host/bookings/{bookingId}/confirm"]).toBeDefined();
    expect(contract.paths["/api/v1/host/bookings/{bookingId}/decline"]).toBeDefined();
    expect(contract.paths["/api/v1/internal/run-maintenance"]).toBeDefined();

    const hostBookingDetailKeys = [
      ...(contract.components.schemas.HostBookingDetail.required ?? []),
    ].sort();
    const guestSummaryKeys = [
      ...(contract.components.schemas.BookingGuestSummary.required ?? []),
    ].sort();
    const listingSummaryKeys = [
      ...(contract.components.schemas.BookingListingSummary.required ?? []),
    ].sort();
    const hostBookingsRespKeys = [
      ...(contract.components.schemas.HostBookingsResponse.required ?? []),
    ].sort();
    const hostBookingRespKeys = [
      ...(contract.components.schemas.HostBookingResponse.required ?? []),
    ].sort();
    const confirmRespKeys = [
      ...(contract.components.schemas.ConfirmHostBookingResponse.required ?? []),
    ].sort();
    const maintRespKeys = [
      ...(contract.components.schemas.RunMaintenanceResponse.required ?? []),
    ].sort();

    expect(Object.keys(listAllBody).sort()).toEqual(hostBookingsRespKeys);
    expect(Object.keys(declineWithReasonBody).sort()).toEqual(hostBookingRespKeys);
    expect(Object.keys(declineWithReasonBody.booking).sort()).toEqual(hostBookingDetailKeys);
    expect(Object.keys(declineWithReasonBody.booking.guest).sort()).toEqual(guestSummaryKeys);
    expect(Object.keys(declineWithReasonBody.booking.listing).sort()).toEqual(listingSummaryKeys);

    // Create and confirm a fresh booking to check ConfirmHostBookingResponse and unlocked keys parity.
    const booking3 = await createBooking(app, guestA.token, listing.id, "2027-09-01", "2027-09-03");
    const confirm3Res = await app.request(`/api/v1/host/bookings/${booking3.id}/confirm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(confirm3Res.status).toBe(200);
    const confirm3Body = (await confirm3Res.json()) as Record<string, unknown> & {
      booking: Record<string, unknown>;
    };
    expect(Object.keys(confirm3Body).sort()).toEqual(confirmRespKeys);
    expect(Object.keys(confirm3Body.booking).sort()).toEqual(hostBookingDetailKeys);

    const unlockedBookingRes = await app.request(`/api/v1/bookings/${booking3.id}`, {
      headers: { Authorization: `Bearer ${guestA.token}` },
    });
    expect(unlockedBookingRes.status).toBe(200);
    const unlockedBookingBody = (await unlockedBookingRes.json()) as {
      booking: Record<string, unknown>;
    };
    expect(Object.keys(unlockedBookingBody.booking).sort()).toEqual(
      Object.keys(contract.components.schemas.GuestBookingDetail.properties ?? {}).sort(),
    );

    const unlockedListingRes = await app.request(`/api/v1/listings/${listing.id}?month=2027-09`, {
      headers: { Authorization: `Bearer ${guestA.token}` },
    });
    expect(unlockedListingRes.status).toBe(200);
    const unlockedListingBody = (await unlockedListingRes.json()) as {
      listing: Record<string, unknown>;
    };
    expect(Object.keys(unlockedListingBody.listing).sort()).toEqual(
      Object.keys(contract.components.schemas.PublicListingDetail.properties ?? {}).sort(),
    );

    const maintRes = await app.request("/api/v1/internal/run-maintenance", { method: "POST" });
    expect(maintRes.status).toBe(200);
    const maintBody = (await maintRes.json()) as Record<string, unknown>;
    expect(Object.keys(maintBody).sort()).toEqual(maintRespKeys);
  });
});
