import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  SESSION_COOKIE_NAME,
  parseConfig,
  type CancellationPolicy,
} from "@mini-airbnb/core";
import {
  bookings,
  createDbPool,
  pingDatabase,
  users,
} from "@mini-airbnb/db";
import { createApp } from "../src/app.js";
import type {
  BookingRequestResponseDto,
  CancelBookingPreviewResponseDto,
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
  readonly enum?: readonly string[];
  readonly required?: readonly string[];
  readonly properties?: Record<string, unknown>;
}

interface OpenApiParameterObject {
  readonly name: string;
  readonly in: string;
}

interface OpenApiOperationObject {
  readonly operationId?: string;
  readonly parameters?: readonly OpenApiParameterObject[];
}

interface OpenApiDoc {
  readonly paths: Record<string, Record<string, OpenApiOperationObject>>;
  readonly components: {
    readonly schemas: {
      readonly BookingStatusGroup: OpenApiSchemaObject;
      readonly CancelBookingPreview: OpenApiSchemaObject;
      readonly CancelBookingPreviewResponse: OpenApiSchemaObject;
      readonly GuestCancelBookingRequest: OpenApiSchemaObject;
      readonly HostCancelBookingRequest: OpenApiSchemaObject;
      readonly RunMaintenanceRequest: OpenApiSchemaObject;
      readonly RunMaintenanceResponse: OpenApiSchemaObject;
    };
  };
}

interface ErrorResponseBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details: {
      readonly status?: string;
      readonly issues?: readonly { readonly path: string; readonly message: string }[];
    };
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
const { pool, db } = createDbPool(config.testDatabaseUrl, { max: 6 });
const tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-airbnb-cancel-complete-test-"));
const createdEmails: string[] = [];
const createdMailpitIds = new Set<string>();

const runTag = `cc${randomUUID().slice(0, 8)}`;
const SECRET_ADDRESS = `815 Maple Ridge Rd ${runTag}, Unit 4B`;
const SECRET_CHECK_IN = `Lockbox 7741# on porch pillar ${runTag}`;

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
    readonly city?: string;
    readonly full_address?: string;
    readonly check_in_instructions?: string | null;
    readonly nightly_price_cents?: number;
    readonly cleaning_fee_cents?: number;
    readonly min_nights?: number;
    readonly cancellation_policy?: CancellationPolicy;
  } = {},
): Promise<HostListingDto> {
  const createRes = await sendJson(
    app,
    "POST",
    "/api/v1/host/listings",
    {
      title: overrides.title ?? `Maple Ridge Suite ${runTag}`,
      description: "Sunlit cedar suite overlooking the marina.",
      property_type: "apartment",
      city: overrides.city ?? `Portland-${runTag}`,
      neighborhood: "Pearl District",
      full_address: overrides.full_address ?? SECRET_ADDRESS,
      check_in_instructions:
        overrides.check_in_instructions === undefined
          ? SECRET_CHECK_IN
          : overrides.check_in_instructions,
      house_rules: "Quiet hours after 10 PM.",
      max_guests: 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1.5,
      amenities: ["wifi", "kitchen", "ac"],
      nightly_price_cents: overrides.nightly_price_cents ?? 15_000,
      cleaning_fee_cents: overrides.cleaning_fee_cents ?? 5_000,
      min_nights: overrides.min_nights ?? 1,
      cancellation_policy: overrides.cancellation_policy ?? "flexible",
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
      guest_note: "Excited for the trip.",
    },
    { Authorization: `Bearer ${guestToken}` },
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as BookingRequestResponseDto).booking;
}

async function confirmBooking(
  app: ReturnType<typeof createApp>,
  hostToken: string,
  bookingId: string,
): Promise<ConfirmHostBookingResponseDto["booking"]> {
  const res = await app.request(`/api/v1/host/bookings/${bookingId}/confirm`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hostToken}` },
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as ConfirmHostBookingResponseDto).booking;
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

describe("Booking Grouping, Cancellation Policies, Date Release & Completion", () => {
  it("AC-P0-6.1: guest previews and cancels pending bookings with and without reason, keeps private address locked, and notifies host via Mailpit", async () => {
    let clock = new Date("2027-08-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => clock });

    const host = await registerAccount(app, "p9-host-pending", "Noah Host");
    const guest = await registerAccount(app, "p9-guest-pending", "Aria Guest");
    const listing = await createPublishedListing(app, host.token, {
      title: `Pending Cancel Loft ${runTag}`,
      cancellation_policy: "strict",
    });

    const bookingWithReason = await createBooking(
      app,
      guest.token,
      listing.id,
      "2027-08-05",
      "2027-08-08",
    );
    const bookingWithoutReason = await createBooking(
      app,
      guest.token,
      listing.id,
      "2027-08-12",
      "2027-08-15",
    );

    // Preview pending booking via Cookie auth (even under strict policy close to check-in, pending is always free).
    clock = new Date("2027-08-01T12:00:00.000Z");
    const previewRes = await app.request(
      `/api/v1/bookings/${bookingWithReason.id}/cancel-preview`,
      {
        method: "GET",
        headers: { Cookie: guest.cookie },
      },
    );
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get("cache-control")).toBe("no-store");
    const previewBody = (await previewRes.json()) as CancelBookingPreviewResponseDto;
    expect(previewBody.preview).toEqual({
      booking_id: bookingWithReason.id,
      status: "pending",
      cancellation_policy: "strict",
      cancel_penalty_type: "free_cancel",
      cancel_penalty_cents: 0,
      total_price_cents: bookingWithReason.total_price_cents,
      nightly_price_snapshot_cents: bookingWithReason.nightly_price_snapshot_cents,
      free_cancel_deadline: null,
      evaluated_at: clock.toISOString(),
    });

    // Cancel pending booking WITH reason.
    const cancel1Res = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${bookingWithReason.id}/cancel`,
      { cancel_reason: "  Flight rescheduled to next month.  " },
      { Cookie: guest.cookie },
    );
    expect(cancel1Res.status).toBe(200);
    expect(cancel1Res.headers.get("cache-control")).toBe("no-store");
    const cancelled1 = ((await cancel1Res.json()) as BookingRequestResponseDto).booking;
    expect(cancelled1.status).toBe("cancelled_by_guest");
    expect(cancelled1.cancel_reason).toBe("Flight rescheduled to next month.");
    expect(cancelled1.cancel_penalty_type).toBe("free_cancel");
    expect(cancelled1.cancel_penalty_cents).toBe(0);
    expect(cancelled1.cancelled_at).toBe(clock.toISOString());
    expect("full_address" in cancelled1).toBe(false);
    expect("check_in_instructions" in cancelled1).toBe(false);

    // Cancel second pending booking WITHOUT request body.
    const cancel2Res = await app.request(`/api/v1/bookings/${bookingWithoutReason.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(cancel2Res.status).toBe(200);
    const cancelled2 = ((await cancel2Res.json()) as BookingRequestResponseDto).booking;
    expect(cancelled2.status).toBe("cancelled_by_guest");
    expect(cancelled2.cancel_reason).toBeNull();
    expect(cancelled2.cancel_penalty_type).toBe("free_cancel");
    expect(cancelled2.cancel_penalty_cents).toBe(0);
    expect(cancelled2.cancelled_at).toBe(clock.toISOString());
    expect("full_address" in cancelled2).toBe(false);
    expect("check_in_instructions" in cancelled2).toBe(false);

    // Host receives 2 booking request emails + 2 guest cancellation emails in Mailpit.
    const hostMessages = await waitForMailpitMessages(host.email, 4);
    const cancelEmails = hostMessages.filter((msg) =>
      msg.Subject.includes("Booking cancelled by guest"),
    );
    expect(cancelEmails).toHaveLength(2);
    const withReasonEmail = cancelEmails.find((msg) =>
      msg.Text.includes("Flight rescheduled to next month."),
    );
    expect(withReasonEmail).toBeDefined();
    expect(withReasonEmail?.Text).toContain("Free cancellation ($0)");
    expect(withReasonEmail?.Text).toContain("/host/bookings");
  });

  it("AC-P0-6.2: evaluates flexible, moderate, and strict UTC cutoffs accurately, matches preview to cancel, and preserves snapshotted policy", async () => {
    let clock = new Date("2027-08-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => clock });

    const host = await registerAccount(app, "p9-host-policy", "Elena PolicyHost");
    const guest = await registerAccount(app, "p9-guest-policy", "Liam PolicyGuest");

    // 1) Flexible listing ($120/night + $30 cleaning -> 2 nights = $270)
    const flexListing = await createPublishedListing(app, host.token, {
      title: `Flexible Stay ${runTag}`,
      nightly_price_cents: 12_000,
      cleaning_fee_cents: 3_000,
      cancellation_policy: "flexible",
    });

    const flexEarly = await createBooking(app, guest.token, flexListing.id, "2027-08-10", "2027-08-12");
    await confirmBooking(app, host.token, flexEarly.id);

    const flexLate = await createBooking(app, guest.token, flexListing.id, "2027-08-15", "2027-08-17");
    await confirmBooking(app, host.token, flexLate.id);

    // Host mutates listing policy to strict AFTER bookings were created — snapshot must win.
    const policyChangeRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${flexListing.id}`,
      { cancellation_policy: "strict" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(policyChangeRes.status).toBe(200);

    // Exactly 24h before 2027-08-10T00:00:00Z -> free_cancel (0) using snapshotted flexible policy.
    clock = new Date("2027-08-09T00:00:00.000Z");
    const flexEarlyPreviewRes = await app.request(
      `/api/v1/bookings/${flexEarly.id}/cancel-preview`,
      { headers: { Authorization: `Bearer ${guest.token}` } },
    );
    expect(flexEarlyPreviewRes.status).toBe(200);
    const flexEarlyPreview = ((await flexEarlyPreviewRes.json()) as CancelBookingPreviewResponseDto)
      .preview;
    expect(flexEarlyPreview.cancellation_policy).toBe("flexible");
    expect(flexEarlyPreview.cancel_penalty_type).toBe("free_cancel");
    expect(flexEarlyPreview.cancel_penalty_cents).toBe(0);
    expect(flexEarlyPreview.free_cancel_deadline).toBe("2027-08-09T00:00:00.000Z");

    const flexEarlyCancelRes = await app.request(`/api/v1/bookings/${flexEarly.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(flexEarlyCancelRes.status).toBe(200);
    const flexEarlyCancelled = ((await flexEarlyCancelRes.json()) as BookingRequestResponseDto)
      .booking;
    expect(flexEarlyCancelled.cancellation_policy_snapshot).toBe("flexible");
    expect(flexEarlyCancelled.cancel_penalty_type).toBe(flexEarlyPreview.cancel_penalty_type);
    expect(flexEarlyCancelled.cancel_penalty_cents).toBe(flexEarlyPreview.cancel_penalty_cents);

    // 1ms past 24h before 2027-08-15T00:00:00Z -> late_cancel (1 night = 12_000 cents).
    clock = new Date("2027-08-14T00:00:00.001Z");
    const flexLatePreviewRes = await app.request(`/api/v1/bookings/${flexLate.id}/cancel-preview`, {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(flexLatePreviewRes.status).toBe(200);
    const flexLatePreview = ((await flexLatePreviewRes.json()) as CancelBookingPreviewResponseDto)
      .preview;
    expect(flexLatePreview.cancellation_policy).toBe("flexible");
    expect(flexLatePreview.cancel_penalty_type).toBe("late_cancel");
    expect(flexLatePreview.cancel_penalty_cents).toBe(12_000);

    const flexLateCancelRes = await app.request(`/api/v1/bookings/${flexLate.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(flexLateCancelRes.status).toBe(200);
    const flexLateCancelled = ((await flexLateCancelRes.json()) as BookingRequestResponseDto)
      .booking;
    expect(flexLateCancelled.cancel_penalty_type).toBe("late_cancel");
    expect(flexLateCancelled.cancel_penalty_cents).toBe(12_000);

    // 2) Moderate listing with odd total (1 night * 10_001 + 0 = 10_001 -> 50% half-up = 5_001)
    clock = new Date("2027-08-01T10:00:00.000Z");
    const modListing = await createPublishedListing(app, host.token, {
      title: `Moderate Stay ${runTag}`,
      nightly_price_cents: 10_001,
      cleaning_fee_cents: 0,
      min_nights: 1,
      cancellation_policy: "moderate",
    });

    const modEarly = await createBooking(app, guest.token, modListing.id, "2027-08-20", "2027-08-21");
    await confirmBooking(app, host.token, modEarly.id);

    const modLate = await createBooking(app, guest.token, modListing.id, "2027-08-25", "2027-08-26");
    await confirmBooking(app, host.token, modLate.id);

    // Exactly 5 days before 2027-08-20 -> free_cancel (0)
    clock = new Date("2027-08-15T00:00:00.000Z");
    const modEarlyPreviewRes = await app.request(`/api/v1/bookings/${modEarly.id}/cancel-preview`, {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(modEarlyPreviewRes.status).toBe(200);
    const modEarlyPreview = ((await modEarlyPreviewRes.json()) as CancelBookingPreviewResponseDto)
      .preview;
    expect(modEarlyPreview.cancel_penalty_type).toBe("free_cancel");
    expect(modEarlyPreview.cancel_penalty_cents).toBe(0);
    expect(modEarlyPreview.free_cancel_deadline).toBe("2027-08-15T00:00:00.000Z");

    const modEarlyCancelRes = await app.request(`/api/v1/bookings/${modEarly.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(modEarlyCancelRes.status).toBe(200);
    const modEarlyCancelled = ((await modEarlyCancelRes.json()) as BookingRequestResponseDto)
      .booking;
    expect(modEarlyCancelled.cancel_penalty_type).toBe("free_cancel");
    expect(modEarlyCancelled.cancel_penalty_cents).toBe(0);

    // 1ms past 5 days before 2027-08-25 -> late_cancel (50% of 10_001 = 5_001)
    clock = new Date("2027-08-20T00:00:00.001Z");
    const modLatePreviewRes = await app.request(`/api/v1/bookings/${modLate.id}/cancel-preview`, {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(modLatePreviewRes.status).toBe(200);
    const modLatePreview = ((await modLatePreviewRes.json()) as CancelBookingPreviewResponseDto)
      .preview;
    expect(modLatePreview.cancel_penalty_type).toBe("late_cancel");
    expect(modLatePreview.cancel_penalty_cents).toBe(5_001);

    const modLateCancelRes = await app.request(`/api/v1/bookings/${modLate.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(modLateCancelRes.status).toBe(200);
    const modLateCancelled = ((await modLateCancelRes.json()) as BookingRequestResponseDto).booking;
    expect(modLateCancelled.cancel_penalty_type).toBe("late_cancel");
    expect(modLateCancelled.cancel_penalty_cents).toBe(5_001);

    // 3) Strict listing ($200/night * 2 + $50 = $450 = 45_000 cents)
    clock = new Date("2027-08-01T10:00:00.000Z");
    const strictListing = await createPublishedListing(app, host.token, {
      title: `Strict Stay ${runTag}`,
      nightly_price_cents: 20_000,
      cleaning_fee_cents: 5_000,
      cancellation_policy: "strict",
    });

    // Strict A: created 2027-08-01T10:00Z, check_in 2027-08-20 (19 days away) -> cancelled at +48h -> free_cancel
    const strictFree = await createBooking(
      app,
      guest.token,
      strictListing.id,
      "2027-08-20",
      "2027-08-22",
    );
    await confirmBooking(app, host.token, strictFree.id);

    // Strict B: created 2027-08-01T10:00Z, check_in 2027-08-25 -> cancelled at +48h + 1ms -> late_cancel (100%)
    const strictPast48h = await createBooking(
      app,
      guest.token,
      strictListing.id,
      "2027-08-25",
      "2027-08-27",
    );
    await confirmBooking(app, host.token, strictPast48h.id);

    // Strict C: created 2027-08-01T10:00Z, check_in 2027-08-10 (< 14d away) -> late_cancel (100%) even within 1h
    const strictUnder14d = await createBooking(
      app,
      guest.token,
      strictListing.id,
      "2027-08-10",
      "2027-08-12",
    );
    await confirmBooking(app, host.token, strictUnder14d.id);

    // Within 1h of booking, check_in < 14 days away -> late_cancel (100%), free_cancel_deadline = null
    clock = new Date("2027-08-01T11:00:00.000Z");
    const strictUnder14PreviewRes = await app.request(
      `/api/v1/bookings/${strictUnder14d.id}/cancel-preview`,
      { headers: { Authorization: `Bearer ${guest.token}` } },
    );
    expect(strictUnder14PreviewRes.status).toBe(200);
    const strictUnder14Preview = (
      (await strictUnder14PreviewRes.json()) as CancelBookingPreviewResponseDto
    ).preview;
    expect(strictUnder14Preview.cancel_penalty_type).toBe("late_cancel");
    expect(strictUnder14Preview.cancel_penalty_cents).toBe(45_000);
    expect(strictUnder14Preview.free_cancel_deadline).toBeNull();

    const strictUnder14CancelRes = await app.request(
      `/api/v1/bookings/${strictUnder14d.id}/cancel`,
      { method: "POST", headers: { Authorization: `Bearer ${guest.token}` } },
    );
    expect(strictUnder14CancelRes.status).toBe(200);
    const strictUnder14Cancelled = (
      (await strictUnder14CancelRes.json()) as BookingRequestResponseDto
    ).booking;
    expect(strictUnder14Cancelled.cancel_penalty_type).toBe("late_cancel");
    expect(strictUnder14Cancelled.cancel_penalty_cents).toBe(45_000);

    // Exactly at created_at + 48h and >= 14 days before 2027-08-20 -> free_cancel (0)
    clock = new Date("2027-08-03T10:00:00.000Z");
    const strictFreePreviewRes = await app.request(
      `/api/v1/bookings/${strictFree.id}/cancel-preview`,
      { headers: { Authorization: `Bearer ${guest.token}` } },
    );
    expect(strictFreePreviewRes.status).toBe(200);
    const strictFreePreview = (
      (await strictFreePreviewRes.json()) as CancelBookingPreviewResponseDto
    ).preview;
    expect(strictFreePreview.cancel_penalty_type).toBe("free_cancel");
    expect(strictFreePreview.cancel_penalty_cents).toBe(0);
    expect(strictFreePreview.free_cancel_deadline).toBe("2027-08-03T10:00:00.000Z");

    const strictFreeCancelRes = await app.request(`/api/v1/bookings/${strictFree.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(strictFreeCancelRes.status).toBe(200);
    const strictFreeCancelled = ((await strictFreeCancelRes.json()) as BookingRequestResponseDto)
      .booking;
    expect(strictFreeCancelled.cancel_penalty_type).toBe("free_cancel");
    expect(strictFreeCancelled.cancel_penalty_cents).toBe(0);

    // 1ms past created_at + 48h (still > 14 days before 2027-08-25) -> late_cancel (100%)
    clock = new Date("2027-08-03T10:00:00.001Z");
    const strictPast48PreviewRes = await app.request(
      `/api/v1/bookings/${strictPast48h.id}/cancel-preview`,
      { headers: { Authorization: `Bearer ${guest.token}` } },
    );
    expect(strictPast48PreviewRes.status).toBe(200);
    const strictPast48Preview = (
      (await strictPast48PreviewRes.json()) as CancelBookingPreviewResponseDto
    ).preview;
    expect(strictPast48Preview.cancel_penalty_type).toBe("late_cancel");
    expect(strictPast48Preview.cancel_penalty_cents).toBe(45_000);

    const strictPast48CancelRes = await app.request(
      `/api/v1/bookings/${strictPast48h.id}/cancel`,
      { method: "POST", headers: { Authorization: `Bearer ${guest.token}` } },
    );
    expect(strictPast48CancelRes.status).toBe(200);
    const strictPast48Cancelled = (
      (await strictPast48CancelRes.json()) as BookingRequestResponseDto
    ).booking;
    expect(strictPast48Cancelled.cancel_penalty_type).toBe("late_cancel");
    expect(strictPast48Cancelled.cancel_penalty_cents).toBe(45_000);
  });

  it("AC-P0-6.3: guest and host cancellations immediately release dates, re-lock private address, require host reason, enforce auth/ownership, and allow rebooking", async () => {
    const clock = new Date("2027-10-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => clock });

    const uniqueCity = `ReleaseCity-${runTag}`;
    const host = await registerAccount(app, "p9-host-release", "Maya Host");
    const guest1 = await registerAccount(app, "p9-guest-rel1", "Owen GuestOne");
    const guest2 = await registerAccount(app, "p9-guest-rel2", "Zoe GuestTwo");
    const guest3 = await registerAccount(app, "p9-guest-rel3", "Theo GuestThree");
    const outsider = await registerAccount(app, "p9-outsider-rel", "Kira Outsider");

    const listing = await createPublishedListing(app, host.token, {
      title: `Harbor Release House ${runTag}`,
      city: uniqueCity,
      cancellation_policy: "flexible",
    });

    // --- Part A: Guest cancels confirmed booking -> dates released + address re-locked + Guest 2 books & confirms ---
    const booking1 = await createBooking(app, guest1.token, listing.id, "2027-10-10", "2027-10-13");
    await confirmBooking(app, host.token, booking1.id);

    // Before cancellation: address unlocked, calendar booked, search hides listing.
    const detailBeforeRes = await app.request(`/api/v1/bookings/${booking1.id}`, {
      headers: { Authorization: `Bearer ${guest1.token}` },
    });
    expect(detailBeforeRes.status).toBe(200);
    const detailBefore = ((await detailBeforeRes.json()) as BookingRequestResponseDto).booking;
    expect(detailBefore.full_address).toBe(SECRET_ADDRESS);
    expect(detailBefore.check_in_instructions).toBe(SECRET_CHECK_IN);

    const listingBeforeRes = await app.request(`/api/v1/listings/${listing.id}`, {
      headers: { Authorization: `Bearer ${guest1.token}` },
    });
    expect(listingBeforeRes.status).toBe(200);
    const listingBefore = ((await listingBeforeRes.json()) as PublicListingDetailResponseDto)
      .listing;
    expect(listingBefore.full_address).toBe(SECRET_ADDRESS);

    const calBeforeRes = await app.request(
      `/api/v1/host/listings/${listing.id}/calendar?month=2027-10`,
      { headers: { Authorization: `Bearer ${host.token}` } },
    );
    expect(calBeforeRes.status).toBe(200);
    const calBefore = (await calBeforeRes.json()) as HostCalendarMonthResponseDto;
    for (const date of ["2027-10-10", "2027-10-11", "2027-10-12"]) {
      expect(calBefore.days.find((d) => d.date === date)?.status).toBe("confirmed");
    }

    const searchBeforeRes = await app.request(
      `/api/v1/listings?city=${encodeURIComponent(uniqueCity)}&check_in=2027-10-10&check_out=2027-10-13`,
    );
    expect(searchBeforeRes.status).toBe(200);
    const searchBefore = (await searchBeforeRes.json()) as {
      listings: PublicListingSummaryDto[];
    };
    expect(searchBefore.listings.some((item) => item.id === listing.id)).toBe(false);

    // Ownership & auth checks before cancelling:
    expect(
      (await app.request(`/api/v1/bookings/${booking1.id}/cancel-preview`)).status,
    ).toBe(401);
    expect(
      (await app.request(`/api/v1/bookings/${booking1.id}/cancel`, { method: "POST" })).status,
    ).toBe(401);
    expect(
      (
        await sendJson(app, "POST", `/api/v1/host/bookings/${booking1.id}/cancel`, {
          cancel_reason: "Pipe leak",
        })
      ).status,
    ).toBe(401);

    // Outsider cannot preview or cancel Guest 1's booking, nor cancel as Host.
    const outsiderPreview = await app.request(`/api/v1/bookings/${booking1.id}/cancel-preview`, {
      headers: { Authorization: `Bearer ${outsider.token}` },
    });
    expect(outsiderPreview.status).toBe(403);
    const outsiderGuestCancel = await app.request(`/api/v1/bookings/${booking1.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${outsider.token}` },
    });
    expect(outsiderGuestCancel.status).toBe(403);
    const outsiderHostCancel = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${booking1.id}/cancel`,
      { cancel_reason: "Not my listing" },
      { Authorization: `Bearer ${outsider.token}` },
    );
    expect(outsiderHostCancel.status).toBe(403);

    // Invalid UUID -> 400; missing UUID -> 404.
    const badUuidRes = await app.request("/api/v1/bookings/not-a-uuid/cancel-preview", {
      headers: { Authorization: `Bearer ${guest1.token}` },
    });
    expect(badUuidRes.status).toBe(400);
    const missingId = randomUUID();
    const missingRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${missingId}/cancel`,
      { cancel_reason: "Maintenance" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(missingRes.status).toBe(404);

    // Guest 1 cancels confirmed booking.
    const guestCancelRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${booking1.id}/cancel`,
      { cancel_reason: "Change of plans" },
      { Authorization: `Bearer ${guest1.token}` },
    );
    expect(guestCancelRes.status).toBe(200);
    const guestCancelled = ((await guestCancelRes.json()) as BookingRequestResponseDto).booking;
    expect(guestCancelled.status).toBe("cancelled_by_guest");
    expect("full_address" in guestCancelled).toBe(false);
    expect("check_in_instructions" in guestCancelled).toBe(false);

    // Calendar and public search immediately reflect released dates; address is re-locked.
    const calAfterGuestCancelRes = await app.request(
      `/api/v1/host/listings/${listing.id}/calendar?month=2027-10`,
      { headers: { Authorization: `Bearer ${host.token}` } },
    );
    const calAfterGuestCancel =
      (await calAfterGuestCancelRes.json()) as HostCalendarMonthResponseDto;
    for (const date of ["2027-10-10", "2027-10-11", "2027-10-12"]) {
      expect(calAfterGuestCancel.days.find((d) => d.date === date)?.status).toBe("available");
    }

    const searchAfterGuestCancelRes = await app.request(
      `/api/v1/listings?city=${encodeURIComponent(uniqueCity)}&check_in=2027-10-10&check_out=2027-10-13`,
    );
    const searchAfterGuestCancel = (await searchAfterGuestCancelRes.json()) as {
      listings: PublicListingSummaryDto[];
    };
    expect(searchAfterGuestCancel.listings.some((item) => item.id === listing.id)).toBe(true);

    const detailAfterGuestCancelRes = await app.request(`/api/v1/bookings/${booking1.id}`, {
      headers: { Authorization: `Bearer ${guest1.token}` },
    });
    const detailAfterGuestCancel = (
      (await detailAfterGuestCancelRes.json()) as BookingRequestResponseDto
    ).booking;
    expect("full_address" in detailAfterGuestCancel).toBe(false);
    expect("check_in_instructions" in detailAfterGuestCancel).toBe(false);

    const listingAfterGuestCancelRes = await app.request(`/api/v1/listings/${listing.id}`, {
      headers: { Authorization: `Bearer ${guest1.token}` },
    });
    const listingAfterGuestCancel = (
      (await listingAfterGuestCancelRes.json()) as PublicListingDetailResponseDto
    ).listing;
    expect("full_address" in listingAfterGuestCancel).toBe(false);
    expect("check_in_instructions" in listingAfterGuestCancel).toBe(false);

    // Guest 2 immediately books and Host confirms the exact same [2027-10-10, 2027-10-13) range!
    const booking2 = await createBooking(app, guest2.token, listing.id, "2027-10-10", "2027-10-13");
    const confirmed2 = await confirmBooking(app, host.token, booking2.id);
    expect(confirmed2.status).toBe("confirmed");

    // --- Part B: Host cancels confirmed booking -> requires reason, notifies guest, releases dates ---
    const missingReasonRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${booking2.id}/cancel`,
      {},
      { Authorization: `Bearer ${host.token}` },
    );
    expect(missingReasonRes.status).toBe(400);
    const missingReasonErr = (await missingReasonRes.json()) as ErrorResponseBody;
    expect(missingReasonErr.error.code).toBe("VALIDATION_ERROR");
    expect(
      missingReasonErr.error.details.issues?.some((issue) => issue.path === "cancel_reason"),
    ).toBe(true);

    const blankReasonRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${booking2.id}/cancel`,
      { cancel_reason: "   \t  " },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(blankReasonRes.status).toBe(400);
    const blankReasonErr = (await blankReasonRes.json()) as ErrorResponseBody;
    expect(blankReasonErr.error.code).toBe("VALIDATION_ERROR");
    expect(
      blankReasonErr.error.details.issues?.some((issue) => issue.path === "cancel_reason"),
    ).toBe(true);

    // Confirm booking2 is still confirmed after invalid cancel attempts.
    const stillConfirmedRes = await app.request(`/api/v1/host/bookings/${booking2.id}`, {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(((await stillConfirmedRes.json()) as HostBookingResponseDto).booking.status).toBe(
      "confirmed",
    );

    // Host cancels with valid reason.
    const hostCancelRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${booking2.id}/cancel`,
      { cancel_reason: "  Emergency plumbing repair needed.  " },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(hostCancelRes.status).toBe(200);
    expect(hostCancelRes.headers.get("cache-control")).toBe("no-store");
    const hostCancelled = ((await hostCancelRes.json()) as HostBookingResponseDto).booking;
    expect(hostCancelled.status).toBe("cancelled_by_host");
    expect(hostCancelled.cancel_reason).toBe("Emergency plumbing repair needed.");
    expect(hostCancelled.cancel_penalty_type).toBeNull();
    expect(hostCancelled.cancel_penalty_cents).toBeNull();
    expect(hostCancelled.cancelled_at).toBe(clock.toISOString());

    // Guest 2 receives confirmation email + host cancellation email containing the reason.
    const guest2Emails = await waitForMailpitMessages(guest2.email, 2);
    const hostCancelEmail = guest2Emails.find((msg) =>
      msg.Subject.includes("Booking cancelled by host"),
    );
    expect(hostCancelEmail).toBeDefined();
    expect(hostCancelEmail?.Text).toContain("Emergency plumbing repair needed.");
    expect(hostCancelEmail?.Text).toContain(`/trips/${booking2.id}`);

    // Guest 2's private access is revoked immediately.
    const guest2DetailRes = await app.request(`/api/v1/bookings/${booking2.id}`, {
      headers: { Authorization: `Bearer ${guest2.token}` },
    });
    const guest2Detail = ((await guest2DetailRes.json()) as BookingRequestResponseDto).booking;
    expect("full_address" in guest2Detail).toBe(false);
    expect("check_in_instructions" in guest2Detail).toBe(false);

    // Host calendar and public search immediately reflect released dates after Host cancel too.
    const calAfterHostCancelRes = await app.request(
      `/api/v1/host/listings/${listing.id}/calendar?month=2027-10`,
      { headers: { Authorization: `Bearer ${host.token}` } },
    );
    const calAfterHostCancel =
      (await calAfterHostCancelRes.json()) as HostCalendarMonthResponseDto;
    for (const date of ["2027-10-10", "2027-10-11", "2027-10-12"]) {
      expect(calAfterHostCancel.days.find((d) => d.date === date)?.status).toBe("available");
    }

    const searchAfterHostCancelRes = await app.request(
      `/api/v1/listings?city=${encodeURIComponent(uniqueCity)}&check_in=2027-10-10&check_out=2027-10-13`,
    );
    const searchAfterHostCancel = (await searchAfterHostCancelRes.json()) as {
      listings: PublicListingSummaryDto[];
    };
    expect(searchAfterHostCancel.listings.some((item) => item.id === listing.id)).toBe(true);

    // Guest 3 immediately rebooks and Host confirms the exact same [2027-10-10, 2027-10-13) range!
    const booking3 = await createBooking(app, guest3.token, listing.id, "2027-10-10", "2027-10-13");
    const confirmed3 = await confirmBooking(app, host.token, booking3.id);
    expect(confirmed3.status).toBe("confirmed");

    // Host trying to cancel a pending booking returns 409 BOOKING_INVALID_STATE.
    const pendingBooking = await createBooking(
      app,
      guest1.token,
      listing.id,
      "2027-10-20",
      "2027-10-22",
    );
    const hostCancelPendingRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${pendingBooking.id}/cancel`,
      { cancel_reason: "Should use decline instead" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(hostCancelPendingRes.status).toBe(409);
    const hostCancelPendingErr = (await hostCancelPendingRes.json()) as ErrorResponseBody;
    expect(hostCancelPendingErr.error.code).toBe("BOOKING_INVALID_STATE");
    expect(hostCancelPendingErr.error.details.status).toBe("pending");
  });

  it("AC-P0-6.4: completes confirmed bookings strictly after UTC check_out idempotently, isolates by listing_id, blocks terminal cancellations, and handles overdue pending expiry", async () => {
    let clock = new Date("2027-11-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => clock });

    const host = await registerAccount(app, "p9-host-comp", "Caleb CompHost");
    const guestA = await registerAccount(app, "p9-guest-compA", "Nora GuestA");
    const guestB = await registerAccount(app, "p9-guest-compB", "Eli GuestB");
    const guestExpired = await registerAccount(app, "p9-guest-exp", "Jules ExpiredGuest");

    const listingA = await createPublishedListing(app, host.token, {
      title: `Completion Cabin A ${runTag}`,
    });
    const listingB = await createPublishedListing(app, host.token, {
      title: `Completion Cabin B ${runTag}`,
    });

    // Listing A: confirmed stay checking out 2027-11-05
    const stayA = await createBooking(app, guestA.token, listingA.id, "2027-11-03", "2027-11-05");
    await confirmBooking(app, host.token, stayA.id);

    // Listing B: confirmed stay checking out 2027-11-05 (for listing_id isolation test)
    const stayB = await createBooking(app, guestB.token, listingB.id, "2027-11-03", "2027-11-05");
    await confirmBooking(app, host.token, stayB.id);

    // Boundary 1: check_out day 23:59:59Z -> NOT completed yet.
    const beforeCutoffRes = await sendJson(app, "POST", "/api/v1/internal/run-maintenance", {
      now: "2027-11-05T23:59:59.000Z",
      listing_id: listingA.id,
    });
    expect(beforeCutoffRes.status).toBe(200);
    const beforeCutoff = (await beforeCutoffRes.json()) as RunMaintenanceResponseDto;
    expect(beforeCutoff.completed_count).toBe(0);

    // Boundary 2: next UTC day 00:00:00Z with listing_id = listingA.id -> completes ONLY stayA.
    const afterCutoffRes = await sendJson(app, "POST", "/api/v1/internal/run-maintenance", {
      now: "2027-11-06T00:00:00.000Z",
      listing_id: listingA.id,
    });
    expect(afterCutoffRes.status).toBe(200);
    const afterCutoff = (await afterCutoffRes.json()) as RunMaintenanceResponseDto;
    expect(afterCutoff.completed_count).toBe(1);
    expect(afterCutoff.ran_at).toBe("2027-11-06T00:00:00.000Z");

    // Verify stayA is completed and STILL unlocks full_address/check_in_instructions, while stayB is untouched.
    const stayADetailRes = await app.request(`/api/v1/bookings/${stayA.id}`, {
      headers: { Authorization: `Bearer ${guestA.token}` },
    });
    const stayADetail = ((await stayADetailRes.json()) as BookingRequestResponseDto).booking;
    expect(stayADetail.status).toBe("completed");
    expect(stayADetail.full_address).toBe(SECRET_ADDRESS);
    expect(stayADetail.check_in_instructions).toBe(SECRET_CHECK_IN);

    const stayBDetailRes = await app.request(`/api/v1/bookings/${stayB.id}`, {
      headers: { Authorization: `Bearer ${guestB.token}` },
    });
    const stayBDetail = ((await stayBDetailRes.json()) as BookingRequestResponseDto).booking;
    expect(stayBDetail.status).toBe("confirmed");

    // Guest A received confirmation email + completion email.
    const guestAEmails = await waitForMailpitMessages(guestA.email, 2);
    const completedEmail = guestAEmails.find((msg) => msg.Subject.includes("Stay completed"));
    expect(completedEmail).toBeDefined();
    expect(completedEmail?.Text).toContain(`/trips/${stayA.id}`);

    // Idempotent repeat for listingA returns 0 completed and sends no extra email.
    const repeatRes = await sendJson(app, "POST", "/api/v1/internal/run-maintenance", {
      now: "2027-11-06T01:00:00.000Z",
      listing_id: listingA.id,
    });
    expect(repeatRes.status).toBe(200);
    expect(((await repeatRes.json()) as RunMaintenanceResponseDto).completed_count).toBe(0);
    expect((await listMailpitMessagesFor(guestA.email)).length).toBe(2);

    // Complete listingB cleanly too.
    const listingBRes = await sendJson(app, "POST", "/api/v1/internal/run-maintenance", {
      now: "2027-11-06T00:00:00.000Z",
      listing_id: listingB.id,
    });
    expect(listingBRes.status).toBe(200);
    expect(((await listingBRes.json()) as RunMaintenanceResponseDto).completed_count).toBe(1);

    // Development mode rejects listing_id test override with 400 VALIDATION_ERROR.
    const devApp = buildTestApp({ now: () => clock, nodeEnv: "development" });
    const devListingOverrideRes = await sendJson(
      devApp,
      "POST",
      "/api/v1/internal/run-maintenance",
      { listing_id: listingA.id },
    );
    expect(devListingOverrideRes.status).toBe(400);
    expect(((await devListingOverrideRes.json()) as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );

    // Overdue pending booking: GET /cancel-preview returns 409 BOOKING_EXPIRED without mutating DB;
    // POST /cancel transitions it to expired, sends expiration email, and returns 409 BOOKING_EXPIRED.
    clock = new Date("2027-11-10T10:00:00.000Z");
    const overduePending = await createBooking(
      app,
      guestExpired.token,
      listingA.id,
      "2027-11-20",
      "2027-11-22",
    );

    clock = new Date("2027-11-11T10:00:01.000Z");
    const expiredPreviewRes = await app.request(
      `/api/v1/bookings/${overduePending.id}/cancel-preview`,
      { headers: { Authorization: `Bearer ${guestExpired.token}` } },
    );
    expect(expiredPreviewRes.status).toBe(409);
    expect(((await expiredPreviewRes.json()) as ErrorResponseBody).error.code).toBe(
      "BOOKING_EXPIRED",
    );

    // Confirm read-only preview did NOT mutate status in DB.
    const [rowAfterPreview] = await db
      .select({ status: bookings.status })
      .from(bookings)
      .where(eq(bookings.id, overduePending.id))
      .limit(1);
    expect(rowAfterPreview?.status).toBe("pending");

    const expiredCancelRes = await app.request(`/api/v1/bookings/${overduePending.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${guestExpired.token}` },
    });
    expect(expiredCancelRes.status).toBe(409);
    expect(((await expiredCancelRes.json()) as ErrorResponseBody).error.code).toBe(
      "BOOKING_EXPIRED",
    );

    const [rowAfterCancel] = await db
      .select({ status: bookings.status })
      .from(bookings)
      .where(eq(bookings.id, overduePending.id))
      .limit(1);
    expect(rowAfterCancel?.status).toBe("expired");

    const expiredGuestEmails = await waitForMailpitMessages(guestExpired.email, 1);
    expect(expiredGuestEmails[0]?.Subject).toContain("Booking request expired");

    // Prepare all 5 terminal states and confirm preview, guest cancel, and host cancel all return 409 BOOKING_INVALID_STATE.
    const declinedBooking = await createBooking(
      app,
      guestA.token,
      listingA.id,
      "2027-11-24",
      "2027-11-25",
    );
    const declineRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${declinedBooking.id}/decline`,
      { host_decline_reason: "Unavailable" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(declineRes.status).toBe(200);

    const guestCancelledBooking = await createBooking(
      app,
      guestA.token,
      listingA.id,
      "2027-11-26",
      "2027-11-27",
    );
    expect(
      (
        await app.request(`/api/v1/bookings/${guestCancelledBooking.id}/cancel`, {
          method: "POST",
          headers: { Authorization: `Bearer ${guestA.token}` },
        })
      ).status,
    ).toBe(200);

    const hostCancelledBooking = await createBooking(
      app,
      guestA.token,
      listingA.id,
      "2027-11-28",
      "2027-11-29",
    );
    await confirmBooking(app, host.token, hostCancelledBooking.id);
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/host/bookings/${hostCancelledBooking.id}/cancel`,
          { cancel_reason: "Schedule change" },
          { Authorization: `Bearer ${host.token}` },
        )
      ).status,
    ).toBe(200);

    const terminalCases: readonly {
      readonly id: string;
      readonly guestToken: string;
      readonly status: string;
    }[] = [
      { id: stayA.id, guestToken: guestA.token, status: "completed" },
      { id: declinedBooking.id, guestToken: guestA.token, status: "declined" },
      { id: overduePending.id, guestToken: guestExpired.token, status: "expired" },
      { id: guestCancelledBooking.id, guestToken: guestA.token, status: "cancelled_by_guest" },
      { id: hostCancelledBooking.id, guestToken: guestA.token, status: "cancelled_by_host" },
    ];

    for (const tc of terminalCases) {
      const pRes = await app.request(`/api/v1/bookings/${tc.id}/cancel-preview`, {
        headers: { Authorization: `Bearer ${tc.guestToken}` },
      });
      expect(pRes.status).toBe(409);
      const pErr = (await pRes.json()) as ErrorResponseBody;
      expect(pErr.error.code).toBe("BOOKING_INVALID_STATE");
      expect(pErr.error.details.status).toBe(tc.status);

      const gcRes = await app.request(`/api/v1/bookings/${tc.id}/cancel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tc.guestToken}` },
      });
      expect(gcRes.status).toBe(409);
      const gcErr = (await gcRes.json()) as ErrorResponseBody;
      expect(gcErr.error.code).toBe("BOOKING_INVALID_STATE");
      expect(gcErr.error.details.status).toBe(tc.status);

      const hcRes = await sendJson(
        app,
        "POST",
        `/api/v1/host/bookings/${tc.id}/cancel`,
        { cancel_reason: "Already closed" },
        { Authorization: `Bearer ${host.token}` },
      );
      expect(hcRes.status).toBe(409);
      const hcErr = (await hcRes.json()) as ErrorResponseBody;
      expect(hcErr.error.code).toBe("BOOKING_INVALID_STATE");
      expect(hcErr.error.details.status).toBe(tc.status);
    }
  });

  it("filters guest trips and host bookings by ?group= and ?status=, rejects combined filters, and matches OpenAPI contract", async () => {
    let clock = new Date("2027-12-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => clock });

    const host = await registerAccount(app, "p9-host-group", "Sora GroupHost");
    const guest = await registerAccount(app, "p9-guest-group", "Milo GroupGuest");
    const listing = await createPublishedListing(app, host.token, {
      title: `Grouping Loft ${runTag}`,
    });

    // 1. completed (check_out 2027-12-03, completed at 2027-12-04T00:00:00Z)
    const completedB = await createBooking(app, guest.token, listing.id, "2027-12-02", "2027-12-03");
    await confirmBooking(app, host.token, completedB.id);

    // 2. expired (created 2027-12-01T10:00Z, expires_at 2027-12-02T10:00Z)
    const expiredB = await createBooking(app, guest.token, listing.id, "2027-12-06", "2027-12-07");

    // Run maintenance at 2027-12-04T00:00:00Z scoped to listing to flip completedB & expiredB.
    const maintRes = await sendJson(app, "POST", "/api/v1/internal/run-maintenance", {
      now: "2027-12-04T00:00:00.000Z",
      listing_id: listing.id,
    });
    expect(maintRes.status).toBe(200);
    const maintBody = (await maintRes.json()) as RunMaintenanceResponseDto;
    expect(maintBody.expired_count).toBe(1);
    expect(maintBody.completed_count).toBe(1);

    clock = new Date("2027-12-04T12:00:00.000Z");

    // 3. pending
    const pendingB = await createBooking(app, guest.token, listing.id, "2027-12-10", "2027-12-11");

    // 4. confirmed (upcoming)
    const confirmedB = await createBooking(app, guest.token, listing.id, "2027-12-12", "2027-12-13");
    await confirmBooking(app, host.token, confirmedB.id);

    // 5. declined
    const declinedB = await createBooking(app, guest.token, listing.id, "2027-12-14", "2027-12-15");
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/host/bookings/${declinedB.id}/decline`,
          { host_decline_reason: "Dates reserved" },
          { Authorization: `Bearer ${host.token}` },
        )
      ).status,
    ).toBe(200);

    // 6. cancelled_by_guest
    const guestCancelledB = await createBooking(
      app,
      guest.token,
      listing.id,
      "2027-12-16",
      "2027-12-17",
    );
    expect(
      (
        await app.request(`/api/v1/bookings/${guestCancelledB.id}/cancel`, {
          method: "POST",
          headers: { Authorization: `Bearer ${guest.token}` },
        })
      ).status,
    ).toBe(200);

    // 7. cancelled_by_host
    const hostCancelledB = await createBooking(
      app,
      guest.token,
      listing.id,
      "2027-12-18",
      "2027-12-19",
    );
    await confirmBooking(app, host.token, hostCancelledB.id);
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/host/bookings/${hostCancelledB.id}/cancel`,
          { cancel_reason: "Maintenance" },
          { Authorization: `Bearer ${host.token}` },
        )
      ).status,
    ).toBe(200);

    const expectedByGroup: Record<string, string[]> = {
      pending: [pendingB.id],
      upcoming: [confirmedB.id],
      completed: [completedB.id],
      cancelled: [hostCancelledB.id, guestCancelledB.id, declinedB.id, expiredB.id],
    };

    // Unfiltered returns all 7 for both Guest and Host.
    const allTrips = ((await (
      await app.request("/api/v1/bookings/trips", {
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as GuestTripsResponseDto).trips;
    expect(allTrips).toHaveLength(7);

    const allHostBookings = ((await (
      await app.request("/api/v1/host/bookings", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as HostBookingsResponseDto).bookings;
    expect(allHostBookings).toHaveLength(7);

    for (const [group, expectedIds] of Object.entries(expectedByGroup)) {
      const tripsRes = await app.request(`/api/v1/bookings/trips?group=${group}`, {
        headers: { Authorization: `Bearer ${guest.token}` },
      });
      expect(tripsRes.status).toBe(200);
      const tripIds = ((await tripsRes.json()) as GuestTripsResponseDto).trips.map((t) => t.id);
      expect(tripIds.sort()).toEqual([...expectedIds].sort());

      const hostRes = await app.request(`/api/v1/host/bookings?group=${group}`, {
        headers: { Authorization: `Bearer ${host.token}` },
      });
      expect(hostRes.status).toBe(200);
      const hostIds = ((await hostRes.json()) as HostBookingsResponseDto).bookings.map((b) => b.id);
      expect(hostIds.sort()).toEqual([...expectedIds].sort());
    }

    // Exact status filter works on both endpoints.
    const tripsDeclinedRes = await app.request("/api/v1/bookings/trips?status=declined", {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(tripsDeclinedRes.status).toBe(200);
    expect(
      ((await tripsDeclinedRes.json()) as GuestTripsResponseDto).trips.map((t) => t.id),
    ).toEqual([declinedB.id]);

    const hostDeclinedRes = await app.request("/api/v1/host/bookings?status=declined", {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(hostDeclinedRes.status).toBe(200);
    expect(
      ((await hostDeclinedRes.json()) as HostBookingsResponseDto).bookings.map((b) => b.id),
    ).toEqual([declinedB.id]);

    // Combining status & group or sending invalid group returns 400 VALIDATION_ERROR on both routes.
    for (const invalidUrl of [
      "/api/v1/bookings/trips?status=pending&group=pending",
      "/api/v1/bookings/trips?group=archived",
      "/api/v1/host/bookings?status=confirmed&group=upcoming",
      "/api/v1/host/bookings?group=archived",
    ]) {
      const token = invalidUrl.includes("/host/") ? host.token : guest.token;
      const res = await app.request(invalidUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
    }

    // OpenAPI parity check for all 3 new endpoints, updated query params, and 5 new schemas.
    const contract = loadOpenApiContract();

    expect(
      contract.paths["/api/v1/bookings/{bookingId}/cancel-preview"]?.get?.operationId,
    ).toBe("previewGuestBookingCancellation");
    expect(contract.paths["/api/v1/bookings/{bookingId}/cancel"]?.post?.operationId).toBe(
      "cancelGuestBooking",
    );
    expect(contract.paths["/api/v1/host/bookings/{bookingId}/cancel"]?.post?.operationId).toBe(
      "cancelHostBooking",
    );

    const tripsParams = (contract.paths["/api/v1/bookings/trips"]?.get?.parameters ?? []).map(
      (p) => p.name,
    );
    expect(tripsParams).toEqual(expect.arrayContaining(["status", "group"]));

    const hostBookingsParams = (contract.paths["/api/v1/host/bookings"]?.get?.parameters ?? []).map(
      (p) => p.name,
    );
    expect(hostBookingsParams).toEqual(expect.arrayContaining(["status", "group"]));

    expect(contract.components.schemas.BookingStatusGroup.enum).toEqual([
      "pending",
      "upcoming",
      "completed",
      "cancelled",
    ]);
    expect(contract.components.schemas.CancelBookingPreviewResponse.required).toEqual(["preview"]);
    expect(contract.components.schemas.GuestCancelBookingRequest.properties).toHaveProperty(
      "cancel_reason",
    );
    expect(contract.components.schemas.HostCancelBookingRequest.required).toEqual([
      "cancel_reason",
    ]);
    expect(contract.components.schemas.RunMaintenanceRequest.properties).toHaveProperty(
      "listing_id",
    );

    // Compare live CancelBookingPreview payload keys 1-1 against OpenAPI CancelBookingPreview required keys.
    const livePreviewRes = await app.request(`/api/v1/bookings/${confirmedB.id}/cancel-preview`, {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect(livePreviewRes.status).toBe(200);
    const livePreview = ((await livePreviewRes.json()) as CancelBookingPreviewResponseDto).preview;
    expect(Object.keys(livePreview).sort()).toEqual(
      [...(contract.components.schemas.CancelBookingPreview.required ?? [])].sort(),
    );
  });
});
