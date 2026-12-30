import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  NOTIFICATION_REFERENCE_TYPES,
  NOTIFICATION_TARGET_ROLES,
  NOTIFICATION_TYPES,
  SESSION_COOKIE_NAME,
  parseConfig,
} from "@mini-airbnb/core";
import { createDbPool, pingDatabase, users } from "@mini-airbnb/db";
import { createApp } from "../src/app.js";
import type { BookingRequestResponseDto } from "../src/routes/bookings.js";
import type { ConversationResponseDto } from "../src/routes/conversations.js";
import type { ConfirmHostBookingResponseDto } from "../src/routes/host-bookings.js";
import type { RunMaintenanceResponseDto } from "../src/routes/internal.js";
import type { HostListingDto } from "../src/routes/listings.js";
import type {
  MarkAllNotificationsReadResponseDto,
  MarkNotificationReadResponseDto,
  NotificationsListResponseDto,
  UnreadNotificationCountResponseDto,
} from "../src/routes/notifications.js";

interface OpenApiSchemaObject {
  readonly additionalProperties?: boolean;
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
  readonly tags?: readonly string[];
  readonly parameters?: readonly OpenApiParameterObject[];
}

interface OpenApiDoc {
  readonly paths: Record<string, Record<string, OpenApiOperationObject>>;
  readonly components: {
    readonly schemas: {
      readonly NotificationType: OpenApiSchemaObject;
      readonly NotificationReferenceType: OpenApiSchemaObject;
      readonly NotificationTargetRole: OpenApiSchemaObject;
      readonly NotificationItem: OpenApiSchemaObject;
      readonly NotificationsListResponse: OpenApiSchemaObject;
      readonly UnreadNotificationCountResponse: OpenApiSchemaObject;
      readonly MarkNotificationReadResponse: OpenApiSchemaObject;
      readonly MarkAllNotificationsReadResponse: OpenApiSchemaObject;
    };
  };
}

interface ErrorResponseBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details: {
      readonly field?: string;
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
const tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-airbnb-notifications-test-"));
const createdEmails: string[] = [];
const createdMailpitIds = new Set<string>();
let phoneCounter = 0;

const runTag = `ntf${randomUUID().slice(0, 8)}`;
const SECRET_ADDRESS = `742 Evergreen Terrace ${runTag}, Unit 12B`;
const SECRET_CHECK_IN = `Lockbox code 4829# beside oak gate ${runTag}`;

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
  phone = `+1-555-${String(1_000_000 + ++phoneCounter)}`,
): Promise<RegisteredAccount> {
  const email = uniqueEmail(prefix);
  const res = await sendJson(app, "POST", "/api/v1/auth/register", {
    email,
    password: "Password123!",
    full_name: fullName,
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { user: { id: string }; token: string };

  // Populate phone so privacy assertions verify phone is never leaked into notifications.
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

async function createPublishedListing(
  app: ReturnType<typeof createApp>,
  hostToken: string,
  title: string,
): Promise<HostListingDto> {
  const createRes = await sendJson(
    app,
    "POST",
    "/api/v1/host/listings",
    {
      title,
      description: "Quiet timber loft near the waterfront.",
      property_type: "apartment",
      city: `Portland-${runTag}`,
      neighborhood: "Pearl District",
      full_address: SECRET_ADDRESS,
      check_in_instructions: SECRET_CHECK_IN,
      house_rules: "Quiet hours after 10 PM.",
      max_guests: 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1.5,
      amenities: ["wifi", "kitchen"],
      nightly_price_cents: 15_000,
      cleaning_fee_cents: 3_500,
      min_nights: 1,
      cancellation_policy: "flexible",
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

describe("Notification Center & Local Email Sync (/api/v1/notifications*)", () => {
  it("enforces 401 auth, Bearer & Cookie parity, Cache-Control: no-store, 400 validation, and 404 NOTIFICATION_NOT_FOUND", async () => {
    const app = buildTestApp();
    const user = await registerAccount(app, "p11-auth-user", "Avery User");

    // 1. All 4 notification endpoints reject unauthenticated requests with 401 + no-store.
    const unauthResponses = await Promise.all([
      app.request("/api/v1/notifications"),
      app.request("/api/v1/notifications/unread-count"),
      app.request("/api/v1/notifications/read-all", { method: "POST" }),
      app.request(`/api/v1/notifications/${randomUUID()}/read`, { method: "POST" }),
    ]);
    for (const res of unauthResponses) {
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");
    }

    // 2. Both Bearer token and session cookie work on all read/write endpoints with no-store.
    const authHeaderVariants: readonly Record<string, string>[] = [
      { Authorization: `Bearer ${user.token}` },
      { Cookie: user.cookie },
    ];
    for (const authHeaders of authHeaderVariants) {
      const listRes = await app.request("/api/v1/notifications", { headers: authHeaders });
      expect(listRes.status).toBe(200);
      expect(listRes.headers.get("cache-control")).toBe("no-store");
      expect((await listRes.json()) as NotificationsListResponseDto).toEqual({
        notifications: [],
        unread_count: 0,
      });

      const countRes = await app.request("/api/v1/notifications/unread-count", {
        headers: authHeaders,
      });
      expect(countRes.status).toBe(200);
      expect(countRes.headers.get("cache-control")).toBe("no-store");
      expect((await countRes.json()) as UnreadNotificationCountResponseDto).toEqual({
        unread_count: 0,
      });

      const readAllRes = await app.request("/api/v1/notifications/read-all", {
        method: "POST",
        headers: authHeaders,
      });
      expect(readAllRes.status).toBe(200);
      expect(readAllRes.headers.get("cache-control")).toBe("no-store");
      const readAllBody = (await readAllRes.json()) as MarkAllNotificationsReadResponseDto;
      expect(readAllBody.marked_count).toBe(0);
      expect(readAllBody.unread_count).toBe(0);
      expect(Date.parse(readAllBody.read_at)).not.toBeNaN();
    }

    // 3. Invalid query params on GET /api/v1/notifications -> 400 VALIDATION_ERROR + no-store.
    for (const invalidQuery of [
      "?limit=0",
      "?limit=101",
      "?limit=abc",
      "?limit=",
      "?unread_only=invalid",
      "?unread_only=",
    ]) {
      const res = await app.request(`/api/v1/notifications${invalidQuery}`, {
        headers: { Authorization: `Bearer ${user.token}` },
      });
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
    }

    // 4. Invalid UUID on POST /:notificationId/read -> 400 VALIDATION_ERROR + no-store.
    const invalidIdRes = await app.request("/api/v1/notifications/not-a-uuid/read", {
      method: "POST",
      headers: { Authorization: `Bearer ${user.token}` },
    });
    expect(invalidIdRes.status).toBe(400);
    expect(invalidIdRes.headers.get("cache-control")).toBe("no-store");
    expect(((await invalidIdRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    // 5. Non-existent UUID on POST /:notificationId/read -> 404 NOTIFICATION_NOT_FOUND + no-store.
    const missingIdRes = await app.request(`/api/v1/notifications/${randomUUID()}/read`, {
      method: "POST",
      headers: { Cookie: user.cookie },
    });
    expect(missingIdRes.status).toBe(404);
    expect(missingIdRes.headers.get("cache-control")).toBe("no-store");
    expect(((await missingIdRes.json()) as ErrorResponseBody).error.code).toBe(
      "NOTIFICATION_NOT_FOUND",
    );
  });

  it("AC-P0-7.2: syncs notifications and Mailpit emails for booking_requested, booking_confirmed, auto-declined, and manual booking_declined", async () => {
    let clock = new Date("2027-10-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => clock });

    const host = await registerAccount(app, "p11-req-host", "Hannah Host");
    const guestA = await registerAccount(app, "p11-req-guest-a", "Owen Guest");
    const guestB = await registerAccount(app, "p11-req-guest-b", "Maya Guest");
    const guestC = await registerAccount(app, "p11-req-guest-c", "Lucas Guest");
    const listing = await createPublishedListing(app, host.token, `Harbor Loft ${runTag}`);

    // 1. booking_requested: Guest A & Guest B submit overlapping requests -> Host gets 2 notifications + 2 Mailpit emails.
    const bookingA = await createBooking(app, guestA.token, listing.id, "2027-10-10", "2027-10-13");
    clock = new Date("2027-10-01T10:05:00.000Z");
    const bookingB = await createBooking(app, guestB.token, listing.id, "2027-10-11", "2027-10-14");

    const hostListBody = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(hostListBody.unread_count).toBe(2);
    expect(hostListBody.notifications).toHaveLength(2);
    expect(hostListBody.notifications.map((n) => n.reference_id)).toEqual([
      bookingB.id,
      bookingA.id,
    ]);
    for (const item of hostListBody.notifications) {
      expect(item.user_id).toBe(host.userId);
      expect(item.type).toBe("booking_requested");
      expect(item.reference_type).toBe("booking");
      expect(item.target_role).toBe("host");
      expect(item.read_at).toBeNull();
      expect(item.title).toContain(listing.title);
    }

    const hostReqEmails = await waitForMailpitMessages(host.email, 2);
    expect(hostReqEmails.some((m) => m.Text.includes(guestA.fullName))).toBe(true);
    expect(hostReqEmails.some((m) => m.Text.includes(guestB.fullName))).toBe(true);

    // 2. booking_confirmed + auto-booking_declined: Host confirms A -> Guest A confirmed, Guest B auto-declined.
    clock = new Date("2027-10-01T11:00:00.000Z");
    const confirmRes = await app.request(`/api/v1/host/bookings/${bookingA.id}/confirm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(confirmRes.status).toBe(200);
    const confirmBody = (await confirmRes.json()) as ConfirmHostBookingResponseDto;
    expect(confirmBody.auto_declined_count).toBe(1);

    const guestANotifs = (await (
      await app.request("/api/v1/notifications", {
        headers: { Cookie: guestA.cookie },
      })
    ).json()) as NotificationsListResponseDto;
    expect(guestANotifs.unread_count).toBe(1);
    expect(guestANotifs.notifications).toHaveLength(1);
    expect(guestANotifs.notifications[0]).toMatchObject({
      user_id: guestA.userId,
      type: "booking_confirmed",
      reference_type: "booking",
      reference_id: bookingA.id,
      target_role: "guest",
      read_at: null,
    });
    const guestAEmails = await waitForMailpitMessages(guestA.email, 1);
    expect(guestAEmails[0]?.Subject).toContain(listing.title);
    expect(guestAEmails[0]?.Text).toContain(SECRET_ADDRESS);

    const guestBNotifs = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${guestB.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(guestBNotifs.unread_count).toBe(1);
    expect(guestBNotifs.notifications).toHaveLength(1);
    expect(guestBNotifs.notifications[0]).toMatchObject({
      user_id: guestB.userId,
      type: "booking_declined",
      reference_type: "booking",
      reference_id: bookingB.id,
      target_role: "guest",
      read_at: null,
    });
    const guestBEmails = await waitForMailpitMessages(guestB.email, 1);
    expect(guestBEmails[0]?.Subject).toContain(listing.title);

    // 3. Manual booking_declined: Guest C requests non-overlapping dates, Host declines with reason.
    clock = new Date("2027-10-01T12:00:00.000Z");
    const bookingC = await createBooking(app, guestC.token, listing.id, "2027-10-20", "2027-10-22");
    clock = new Date("2027-10-01T12:30:00.000Z");
    const declineRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${bookingC.id}/decline`,
      { host_decline_reason: "Scheduled plumbing maintenance" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(declineRes.status).toBe(200);

    const guestCNotifs = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${guestC.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(guestCNotifs.unread_count).toBe(1);
    expect(guestCNotifs.notifications).toHaveLength(1);
    expect(guestCNotifs.notifications[0]).toMatchObject({
      user_id: guestC.userId,
      type: "booking_declined",
      reference_type: "booking",
      reference_id: bookingC.id,
      target_role: "guest",
      read_at: null,
    });
    expect(guestCNotifs.notifications[0]?.body).toContain("Scheduled plumbing maintenance");

    const guestCEmails = await waitForMailpitMessages(guestC.email, 1);
    expect(guestCEmails[0]?.Text).toContain("Scheduled plumbing maintenance");
  });

  it("AC-P0-7.2: syncs booking_cancelled (guest & host), booking_expired, booking_completed, and two-way new_message with Mailpit", async () => {
    let clock = new Date("2027-11-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => clock });

    const host = await registerAccount(app, "p11-life-host", "Nora Host");
    const guestCancel = await registerAccount(app, "p11-life-gcancel", "Ethan Guest");
    const guestHostCancel = await registerAccount(app, "p11-life-hcancel", "Sofia Guest");
    const guestExpired = await registerAccount(app, "p11-life-expired", "Caleb Guest");
    const guestCompleted = await registerAccount(app, "p11-life-complete", "Aria Guest");
    const guestChat = await registerAccount(app, "p11-life-chat", "Milo Guest");
    const listing = await createPublishedListing(app, host.token, `Cedar Studio ${runTag}`);

    // 1. booking_cancelled (by guest) -> Host receives booking_cancelled with target_role = "host" + Mailpit.
    const guestCancelledBooking = await createBooking(
      app,
      guestCancel.token,
      listing.id,
      "2027-11-05",
      "2027-11-07",
    );
    clock = new Date("2027-11-01T11:00:00.000Z");
    const guestCancelRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${guestCancelledBooking.id}/cancel`,
      { cancel_reason: "Flight rescheduled" },
      { Authorization: `Bearer ${guestCancel.token}` },
    );
    expect(guestCancelRes.status).toBe(200);

    const hostNotifsAfterGuestCancel = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    const hostCancelNotif = hostNotifsAfterGuestCancel.notifications.find(
      (n) => n.type === "booking_cancelled" && n.reference_id === guestCancelledBooking.id,
    );
    expect(hostCancelNotif).toMatchObject({
      user_id: host.userId,
      type: "booking_cancelled",
      reference_type: "booking",
      reference_id: guestCancelledBooking.id,
      target_role: "host",
      read_at: null,
    });
    const hostEmailsAfterGuestCancel = await waitForMailpitMessages(host.email, 2);
    expect(
      hostEmailsAfterGuestCancel.some(
        (m) => m.Subject.toLowerCase().includes("cancel") && m.Text.includes("Flight rescheduled"),
      ),
    ).toBe(true);

    // 2. booking_cancelled (by host on confirmed booking) -> Guest receives booking_cancelled with target_role = "guest" + Mailpit.
    clock = new Date("2027-11-01T12:00:00.000Z");
    const hostCancelledBooking = await createBooking(
      app,
      guestHostCancel.token,
      listing.id,
      "2027-11-10",
      "2027-11-12",
    );
    clock = new Date("2027-11-01T12:30:00.000Z");
    expect(
      (
        await app.request(`/api/v1/host/bookings/${hostCancelledBooking.id}/confirm`, {
          method: "POST",
          headers: { Authorization: `Bearer ${host.token}` },
        })
      ).status,
    ).toBe(200);
    clock = new Date("2027-11-01T13:00:00.000Z");
    const hostCancelRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${hostCancelledBooking.id}/cancel`,
      { cancel_reason: "Unexpected roof repair" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(hostCancelRes.status).toBe(200);

    const guestHostCancelNotifs = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${guestHostCancel.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    const guestCancelNotif = guestHostCancelNotifs.notifications.find(
      (n) => n.type === "booking_cancelled" && n.reference_id === hostCancelledBooking.id,
    );
    expect(guestCancelNotif).toMatchObject({
      user_id: guestHostCancel.userId,
      type: "booking_cancelled",
      reference_type: "booking",
      reference_id: hostCancelledBooking.id,
      target_role: "guest",
      read_at: null,
    });
    expect(guestCancelNotif?.body).toContain("Unexpected roof repair");
    // Guest received both booking_confirmed and booking_cancelled emails in Mailpit.
    const guestHostCancelEmails = await waitForMailpitMessages(guestHostCancel.email, 2);
    expect(
      guestHostCancelEmails.some((m) => m.Text.includes("Unexpected roof repair")),
    ).toBe(true);

    // 3. booking_expired + booking_completed via POST /api/v1/internal/run-maintenance.
    clock = new Date("2027-11-02T10:00:00.000Z");
    const expiredBooking = await createBooking(
      app,
      guestExpired.token,
      listing.id,
      "2027-11-20",
      "2027-11-22",
    );
    const completedBooking = await createBooking(
      app,
      guestCompleted.token,
      listing.id,
      "2027-11-15",
      "2027-11-17",
    );
    clock = new Date("2027-11-02T11:00:00.000Z");
    expect(
      (
        await app.request(`/api/v1/host/bookings/${completedBooking.id}/confirm`, {
          method: "POST",
          headers: { Authorization: `Bearer ${host.token}` },
        })
      ).status,
    ).toBe(200);

    // Advance maintenance time past both expiredBooking.expires_at (+24h) and completedBooking.check_out (2027-11-17).
    const maintRes = await sendJson(app, "POST", "/api/v1/internal/run-maintenance", {
      listing_id: listing.id,
      now: "2027-11-18T00:05:00.000Z",
    });
    expect(maintRes.status).toBe(200);
    const maintBody = (await maintRes.json()) as RunMaintenanceResponseDto;
    expect(maintBody.expired_count).toBe(1);
    expect(maintBody.completed_count).toBe(1);

    const expiredGuestNotifs = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${guestExpired.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(expiredGuestNotifs.unread_count).toBe(1);
    expect(expiredGuestNotifs.notifications[0]).toMatchObject({
      user_id: guestExpired.userId,
      type: "booking_expired",
      reference_type: "booking",
      reference_id: expiredBooking.id,
      target_role: "guest",
      read_at: null,
    });
    const expiredEmails = await waitForMailpitMessages(guestExpired.email, 1);
    expect(expiredEmails[0]?.Subject.toLowerCase()).toContain("expired");

    const completedGuestNotifs = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${guestCompleted.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    const completedNotif = completedGuestNotifs.notifications.find(
      (n) => n.type === "booking_completed" && n.reference_id === completedBooking.id,
    );
    expect(completedNotif).toMatchObject({
      user_id: guestCompleted.userId,
      type: "booking_completed",
      reference_type: "booking",
      reference_id: completedBooking.id,
      target_role: "guest",
      read_at: null,
    });
    // Completed guest received booking_confirmed + booking_completed emails.
    const completedEmails = await waitForMailpitMessages(guestCompleted.email, 2);
    expect(
      completedEmails.some((m) => m.Subject.toLowerCase().includes("completed")),
    ).toBe(true);

    // Re-running maintenance is idempotent and does not duplicate notifications.
    const maintRepeatRes = await sendJson(app, "POST", "/api/v1/internal/run-maintenance", {
      listing_id: listing.id,
      now: "2027-11-18T00:05:00.000Z",
    });
    expect(maintRepeatRes.status).toBe(200);
    expect((await maintRepeatRes.json()) as RunMaintenanceResponseDto).toMatchObject({
      expired_count: 0,
      completed_count: 0,
    });
    expect(
      (
        (await (
          await app.request("/api/v1/notifications/unread-count", {
            headers: { Authorization: `Bearer ${guestExpired.token}` },
          })
        ).json()) as UnreadNotificationCountResponseDto
      ).unread_count,
    ).toBe(1);

    // 4. new_message both directions (Guest -> Host and Host -> Guest).
    clock = new Date("2027-11-18T01:00:00.000Z");
    const convRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { listing_id: listing.id },
      { Authorization: `Bearer ${guestChat.token}` },
    );
    expect(convRes.status).toBe(201);
    const convId = ((await convRes.json()) as ConversationResponseDto).conversation.id;

    clock = new Date("2027-11-18T01:05:00.000Z");
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/conversations/${convId}/messages`,
          { body: "Hi Nora, is street parking available nearby?" },
          { Authorization: `Bearer ${guestChat.token}` },
        )
      ).status,
    ).toBe(201);

    const hostMsgNotifs = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    const hostMsgNotif = hostMsgNotifs.notifications.find(
      (n) => n.type === "new_message" && n.reference_id === convId,
    );
    expect(hostMsgNotif).toMatchObject({
      user_id: host.userId,
      type: "new_message",
      reference_type: "conversation",
      reference_id: convId,
      target_role: null,
      read_at: null,
    });
    expect(hostMsgNotif?.body).toContain("Hi Nora, is street parking available nearby?");

    // Host has 4 booking_requested + 1 guest booking_cancelled + 1 new_message = 6 emails.
    const hostAllEmails = await waitForMailpitMessages(host.email, 6);
    expect(
      hostAllEmails.some((m) => m.Text.includes("Hi Nora, is street parking available nearby?")),
    ).toBe(true);

    clock = new Date("2027-11-18T01:10:00.000Z");
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/conversations/${convId}/messages`,
          { body: "Yes Milo, free street parking is right across the park." },
          { Authorization: `Bearer ${host.token}` },
        )
      ).status,
    ).toBe(201);

    const guestMsgNotifs = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${guestChat.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(guestMsgNotifs.unread_count).toBe(1);
    expect(guestMsgNotifs.notifications[0]).toMatchObject({
      user_id: guestChat.userId,
      type: "new_message",
      reference_type: "conversation",
      reference_id: convId,
      target_role: null,
      read_at: null,
    });
    expect(guestMsgNotifs.notifications[0]?.body).toContain(
      "Yes Milo, free street parking is right across the park.",
    );

    const guestChatEmails = await waitForMailpitMessages(guestChat.email, 1);
    expect(guestChatEmails[0]?.Text).toContain(
      "Yes Milo, free street parking is right across the park.",
    );
  });

  it("supports unread_count accuracy with limit/unread_only, newest-first order, and idempotent single/all read actions", async () => {
    let clock = new Date("2027-12-01T08:00:00.000Z");
    const app = buildTestApp({ now: () => clock });

    const host = await registerAccount(app, "p11-read-host", "Claire Host");
    const guest = await registerAccount(app, "p11-read-guest", "Julian Guest");
    const listing = await createPublishedListing(app, host.token, `Maple Retreat ${runTag}`);

    // Generate 3 distinct notifications for Host at T1 < T2 < T3.
    const booking1 = await createBooking(app, guest.token, listing.id, "2027-12-05", "2027-12-06");
    clock = new Date("2027-12-01T08:10:00.000Z");
    const booking2 = await createBooking(app, guest.token, listing.id, "2027-12-08", "2027-12-09");
    clock = new Date("2027-12-01T08:20:00.000Z");
    const booking3 = await createBooking(app, guest.token, listing.id, "2027-12-11", "2027-12-12");

    // Account-wide unread_count is 3 across both /unread-count and paginated /notifications?limit=1.
    const initialCount = (await (
      await app.request("/api/v1/notifications/unread-count", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as UnreadNotificationCountResponseDto;
    expect(initialCount).toEqual({ unread_count: 3 });

    const allList = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(allList.unread_count).toBe(3);
    expect(allList.notifications.map((n) => n.reference_id)).toEqual([
      booking3.id,
      booking2.id,
      booking1.id,
    ]);

    const limitedList = (await (
      await app.request("/api/v1/notifications?limit=1", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(limitedList.notifications).toHaveLength(1);
    expect(limitedList.notifications[0]?.reference_id).toBe(booking3.id);
    expect(limitedList.unread_count).toBe(3);

    const middleNotif = allList.notifications[1];
    expect(middleNotif).toBeDefined();
    if (!middleNotif) {
      throw new Error("Expected middle notification to exist");
    }

    // Mark middle notification read at T4 -> read_at = T4, unread_count = 2.
    clock = new Date("2027-12-01T09:00:00.000Z");
    const markFirstRes = await app.request(`/api/v1/notifications/${middleNotif.id}/read`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(markFirstRes.status).toBe(200);
    expect(markFirstRes.headers.get("cache-control")).toBe("no-store");
    const markFirstBody = (await markFirstRes.json()) as MarkNotificationReadResponseDto;
    expect(markFirstBody.notification.id).toBe(middleNotif.id);
    expect(markFirstBody.notification.read_at).toBe("2027-12-01T09:00:00.000Z");
    expect(markFirstBody.unread_count).toBe(2);

    // Calling mark-read again at T5 is idempotent: preserves original read_at and unread_count.
    clock = new Date("2027-12-01T09:05:00.000Z");
    const markSecondRes = await app.request(`/api/v1/notifications/${middleNotif.id}/read`, {
      method: "POST",
      headers: { Cookie: host.cookie },
    });
    expect(markSecondRes.status).toBe(200);
    const markSecondBody = (await markSecondRes.json()) as MarkNotificationReadResponseDto;
    expect(markSecondBody.notification.read_at).toBe("2027-12-01T09:00:00.000Z");
    expect(markSecondBody.unread_count).toBe(2);

    // unread_only=true excludes middleNotif while unread_only=false returns all 3; both report unread_count = 2.
    const unreadOnlyList = (await (
      await app.request("/api/v1/notifications?unread_only=true", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(unreadOnlyList.unread_count).toBe(2);
    expect(unreadOnlyList.notifications.map((n) => n.reference_id)).toEqual([
      booking3.id,
      booking1.id,
    ]);

    const unreadOnlyLimitedList = (await (
      await app.request("/api/v1/notifications?unread_only=true&limit=1", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(unreadOnlyLimitedList.unread_count).toBe(2);
    expect(unreadOnlyLimitedList.notifications.map((n) => n.reference_id)).toEqual([booking3.id]);

    const allExplicitList = (await (
      await app.request("/api/v1/notifications?unread_only=false", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(allExplicitList.unread_count).toBe(2);
    expect(allExplicitList.notifications).toHaveLength(3);

    // Mark all read at T6 -> marked_count = 2, unread_count = 0.
    clock = new Date("2027-12-01T09:10:00.000Z");
    const readAllFirstRes = await app.request("/api/v1/notifications/read-all", {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(readAllFirstRes.status).toBe(200);
    expect(readAllFirstRes.headers.get("cache-control")).toBe("no-store");
    expect((await readAllFirstRes.json()) as MarkAllNotificationsReadResponseDto).toEqual({
      marked_count: 2,
      unread_count: 0,
      read_at: "2027-12-01T09:10:00.000Z",
    });

    // Calling read-all again at T7 is idempotent -> marked_count = 0, unread_count = 0.
    clock = new Date("2027-12-01T09:15:00.000Z");
    const readAllSecondRes = await app.request("/api/v1/notifications/read-all", {
      method: "POST",
      headers: { Cookie: host.cookie },
    });
    expect(readAllSecondRes.status).toBe(200);
    expect((await readAllSecondRes.json()) as MarkAllNotificationsReadResponseDto).toEqual({
      marked_count: 0,
      unread_count: 0,
      read_at: "2027-12-01T09:15:00.000Z",
    });

    const finalUnreadCount = (await (
      await app.request("/api/v1/notifications/unread-count", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as UnreadNotificationCountResponseDto;
    expect(finalUnreadCount).toEqual({ unread_count: 0 });

    const finalUnreadList = (await (
      await app.request("/api/v1/notifications?unread_only=true", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(finalUnreadList).toEqual({ notifications: [], unread_count: 0 });

    // Confirm middleNotif retained its original T4 read_at while remaining two have T6.
    const finalAllList = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(finalAllList.notifications.map((n) => n.read_at)).toEqual([
      "2027-12-01T09:10:00.000Z",
      "2027-12-01T09:00:00.000Z",
      "2027-12-01T09:10:00.000Z",
    ]);
  });

  it("enforces cross-user 403 isolation and privacy across all notification responses (including booking_confirmed)", async () => {
    const app = buildTestApp();

    const host = await registerAccount(app, "p11-priv-host", "Elena Host", "+1-555-2211009");
    const guest = await registerAccount(app, "p11-priv-guest", "Marcus Guest", "+1-555-3322118");
    const intruder = await registerAccount(
      app,
      "p11-priv-intruder",
      "Victor Intruder",
      "+1-555-4433227",
    );
    const listing = await createPublishedListing(app, host.token, `Privacy Suite ${runTag}`);

    // Trigger booking_requested, booking_confirmed, new_message, and booking_cancelled.
    const booking = await createBooking(app, guest.token, listing.id, "2027-12-15", "2027-12-18");
    expect(
      (
        await app.request(`/api/v1/host/bookings/${booking.id}/confirm`, {
          method: "POST",
          headers: { Authorization: `Bearer ${host.token}` },
        })
      ).status,
    ).toBe(200);

    const convRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { booking_id: booking.id },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(convRes.status).toBe(201);
    const convId = ((await convRes.json()) as ConversationResponseDto).conversation.id;
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/conversations/${convId}/messages`,
          { body: "Looking forward to arriving Friday!" },
          { Authorization: `Bearer ${guest.token}` },
        )
      ).status,
    ).toBe(201);

    const guestListBefore = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(guestListBefore.unread_count).toBe(1);
    const guestConfirmedNotif = guestListBefore.notifications[0];
    expect(guestConfirmedNotif).toBeDefined();
    if (!guestConfirmedNotif) {
      throw new Error("Expected booking_confirmed notification for guest");
    }
    expect(guestConfirmedNotif.type).toBe("booking_confirmed");
    expect(guestConfirmedNotif.read_at).toBeNull();

    // 1. Intruder never sees Guest's or Host's notifications.
    const intruderList = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${intruder.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(intruderList).toEqual({ notifications: [], unread_count: 0 });

    const intruderCount = (await (
      await app.request("/api/v1/notifications/unread-count", {
        headers: { Authorization: `Bearer ${intruder.token}` },
      })
    ).json()) as UnreadNotificationCountResponseDto;
    expect(intruderCount).toEqual({ unread_count: 0 });

    // 2. Both intruder and host are blocked with 403 FORBIDDEN when marking Guest's notification read.
    for (const nonOwnerToken of [intruder.token, host.token]) {
      const forbiddenRes = await app.request(
        `/api/v1/notifications/${guestConfirmedNotif.id}/read`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${nonOwnerToken}` },
        },
      );
      expect(forbiddenRes.status).toBe(403);
      expect(forbiddenRes.headers.get("cache-control")).toBe("no-store");
      expect(((await forbiddenRes.json()) as ErrorResponseBody).error.code).toBe("FORBIDDEN");
    }

    // Guest's notification must remain untouched (read_at still null, unread_count still 1).
    const guestListAfterForbidden = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(guestListAfterForbidden.unread_count).toBe(1);
    expect(guestListAfterForbidden.notifications[0]?.read_at).toBeNull();

    // Trigger booking_cancelled as well so privacy checks cover booking_requested, booking_confirmed, new_message, and booking_cancelled.
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/host/bookings/${booking.id}/cancel`,
          { cancel_reason: "Emergency maintenance" },
          { Authorization: `Bearer ${host.token}` },
        )
      ).status,
    ).toBe(200);

    // 3. Privacy: verify neither title/body nor any response field leaks address, check-in, email, or phone.
    const guestListAfterCancel = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    expect(guestListAfterCancel.notifications.map((n) => n.type).sort()).toEqual([
      "booking_cancelled",
      "booking_confirmed",
    ]);
    const hostList = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    const guestMarkRead = (await (
      await app.request(`/api/v1/notifications/${guestConfirmedNotif.id}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as MarkNotificationReadResponseDto;
    const hostReadAll = (await (
      await app.request("/api/v1/notifications/read-all", {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as MarkAllNotificationsReadResponseDto;

    const secrets = [
      SECRET_ADDRESS,
      SECRET_CHECK_IN,
      host.email,
      guest.email,
      intruder.email,
      host.phone,
      guest.phone,
      intruder.phone,
    ];
    for (const payload of [guestListAfterCancel, hostList, guestMarkRead, hostReadAll]) {
      assertPrivacySafePayload(payload, secrets);
    }
  });

  it("matches contracts/openapi.yaml 1-1 for all 4 notification endpoints, 8 schemas, enums, and live response keys", async () => {
    const app = buildTestApp();
    const contract = loadOpenApiContract();

    // 1. Verify all 4 paths, operationIds, tags, and parameters.
    const listOp = contract.paths["/api/v1/notifications"]?.get;
    const countOp = contract.paths["/api/v1/notifications/unread-count"]?.get;
    const readAllOp = contract.paths["/api/v1/notifications/read-all"]?.post;
    const markReadOp = contract.paths["/api/v1/notifications/{notificationId}/read"]?.post;

    expect(listOp?.operationId).toBe("listNotifications");
    expect(countOp?.operationId).toBe("getUnreadNotificationCount");
    expect(readAllOp?.operationId).toBe("markAllNotificationsRead");
    expect(markReadOp?.operationId).toBe("markNotificationRead");

    for (const op of [listOp, countOp, readAllOp, markReadOp]) {
      expect(op?.tags).toEqual(["Notifications"]);
    }

    expect(
      (listOp?.parameters ?? []).map((p) => `${p.in}:${p.name}`).sort(),
    ).toEqual(["query:limit", "query:unread_only"]);
    expect(
      (markReadOp?.parameters ?? []).map((p) => `${p.in}:${p.name}`),
    ).toEqual(["path:notificationId"]);

    // 2. Verify all 8 schemas, enums, and additionalProperties: false.
    const schemas = contract.components.schemas;
    expect(schemas.NotificationType.enum).toEqual([...NOTIFICATION_TYPES]);
    expect(schemas.NotificationReferenceType.enum).toEqual([...NOTIFICATION_REFERENCE_TYPES]);
    expect(schemas.NotificationTargetRole.enum).toEqual([...NOTIFICATION_TARGET_ROLES]);

    for (const schema of [
      schemas.NotificationItem,
      schemas.NotificationsListResponse,
      schemas.UnreadNotificationCountResponse,
      schemas.MarkNotificationReadResponse,
      schemas.MarkAllNotificationsReadResponse,
    ]) {
      expect(schema.additionalProperties).toBe(false);
    }

    // 3. Verify live JSON responses match OpenAPI required and property keys 1-1.
    const host = await registerAccount(app, "p11-contract-host", "Clara Host");
    const guest = await registerAccount(app, "p11-contract-guest", "Devon Guest");
    const listing = await createPublishedListing(app, host.token, `Contract Loft ${runTag}`);
    await createBooking(app, guest.token, listing.id, "2027-12-20", "2027-12-22");

    const listBody = (await (
      await app.request("/api/v1/notifications", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as NotificationsListResponseDto;
    const countBody = (await (
      await app.request("/api/v1/notifications/unread-count", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as UnreadNotificationCountResponseDto;

    expect(listBody.notifications).toHaveLength(1);
    const firstNotif = listBody.notifications[0];
    expect(firstNotif).toBeDefined();
    if (!firstNotif) {
      throw new Error("Expected at least one notification in contract test");
    }

    const markReadBody = (await (
      await app.request(`/api/v1/notifications/${firstNotif.id}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as MarkNotificationReadResponseDto;
    const readAllBody = (await (
      await app.request("/api/v1/notifications/read-all", {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as MarkAllNotificationsReadResponseDto;

    expect(Object.keys(listBody).sort()).toEqual(
      [...(schemas.NotificationsListResponse.required ?? [])].sort(),
    );
    expect(Object.keys(listBody).sort()).toEqual(
      Object.keys(schemas.NotificationsListResponse.properties ?? {}).sort(),
    );
    expect(Object.keys(firstNotif).sort()).toEqual(
      [...(schemas.NotificationItem.required ?? [])].sort(),
    );
    expect(Object.keys(firstNotif).sort()).toEqual(
      Object.keys(schemas.NotificationItem.properties ?? {}).sort(),
    );
    expect(Object.keys(countBody).sort()).toEqual(
      [...(schemas.UnreadNotificationCountResponse.required ?? [])].sort(),
    );
    expect(Object.keys(countBody).sort()).toEqual(
      Object.keys(schemas.UnreadNotificationCountResponse.properties ?? {}).sort(),
    );
    expect(Object.keys(markReadBody).sort()).toEqual(
      [...(schemas.MarkNotificationReadResponse.required ?? [])].sort(),
    );
    expect(Object.keys(markReadBody).sort()).toEqual(
      Object.keys(schemas.MarkNotificationReadResponse.properties ?? {}).sort(),
    );
    expect(Object.keys(markReadBody.notification).sort()).toEqual(
      [...(schemas.NotificationItem.required ?? [])].sort(),
    );
    expect(Object.keys(readAllBody).sort()).toEqual(
      [...(schemas.MarkAllNotificationsReadResponse.required ?? [])].sort(),
    );
    expect(Object.keys(readAllBody).sort()).toEqual(
      Object.keys(schemas.MarkAllNotificationsReadResponse.properties ?? {}).sort(),
    );
  });
});
