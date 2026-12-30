import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  CONVERSATION_ROLES,
  MAX_MESSAGE_BODY_LENGTH,
  SESSION_COOKIE_NAME,
  parseConfig,
} from "@mini-airbnb/core";
import { createDbPool, pingDatabase, users } from "@mini-airbnb/db";
import { createApp } from "../src/app.js";
import type { BookingRequestResponseDto } from "../src/routes/bookings.js";
import type {
  ConversationDetailResponseDto,
  ConversationResponseDto,
  ConversationsListResponseDto,
  MarkConversationReadResponseDto,
  SendConversationMessageResponseDto,
} from "../src/routes/conversations.js";
import type { HostListingDto } from "../src/routes/listings.js";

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
      readonly BookingListingSummary: OpenApiSchemaObject;
      readonly ConversationRole: OpenApiSchemaObject;
      readonly ConversationParticipant: OpenApiSchemaObject;
      readonly ConversationBookingSummary: OpenApiSchemaObject;
      readonly ConversationLastMessage: OpenApiSchemaObject;
      readonly ConversationSummary: OpenApiSchemaObject;
      readonly ConversationMessage: OpenApiSchemaObject;
      readonly CreateOrOpenConversationRequest: OpenApiSchemaObject;
      readonly SendConversationMessageRequest: OpenApiSchemaObject;
      readonly ConversationResponse: OpenApiSchemaObject;
      readonly ConversationsListResponse: OpenApiSchemaObject;
      readonly ConversationDetailResponse: OpenApiSchemaObject;
      readonly SendConversationMessageResponse: OpenApiSchemaObject;
      readonly MarkConversationReadResponse: OpenApiSchemaObject;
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
const tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-airbnb-conversations-test-"));
const createdEmails: string[] = [];
const createdMailpitIds = new Set<string>();

const runTag = `msg${randomUUID().slice(0, 8)}`;
const SECRET_ADDRESS = `404 Cypress Point Rd ${runTag}, Apt 9C`;
const SECRET_CHECK_IN = `Keycode 9912# behind cedar planter ${runTag}`;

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

async function requestApp(
  app: ReturnType<typeof createApp>,
  url: string,
  init?: RequestInit,
): Promise<Response> {
  return app.request(url, init);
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
  phone = `+1-555-${Math.floor(1000000 + Math.random() * 8999999)}`,
): Promise<RegisteredAccount> {
  const email = uniqueEmail(prefix);
  const res = await sendJson(app, "POST", "/api/v1/auth/register", {
    email,
    password: "Password123!",
    full_name: fullName,
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { user: { id: string }; token: string };

  // Populate phone so privacy assertions prove phone is never leaked into conversation payloads.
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

async function createListing(
  app: ReturnType<typeof createApp>,
  hostToken: string,
  options: {
    readonly title?: string;
    readonly publish?: boolean;
  } = {},
): Promise<HostListingDto> {
  const createRes = await sendJson(
    app,
    "POST",
    "/api/v1/host/listings",
    {
      title: options.title ?? `Cedar Harbor Loft ${runTag}`,
      description: "Quiet timber loft near the ferry dock.",
      property_type: "apartment",
      city: `Seattle-${runTag}`,
      neighborhood: "Belltown",
      full_address: SECRET_ADDRESS,
      check_in_instructions: SECRET_CHECK_IN,
      house_rules: "No smoking indoors.",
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

  const form = new FormData();
  form.append("photo", new File([VALID_PNG_BYTES], "cover.png", { type: "image/png" }));
  const uploadRes = await app.request(`/api/v1/host/listings/${created.id}/photos`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hostToken}` },
    body: form,
  });
  expect(uploadRes.status).toBe(201);

  if (options.publish === false) {
    return created;
  }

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
      guest_note: "Looking forward to our stay.",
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

  throw new Error(`Timed out waiting for ${expectedCount} Mailpit messages to ${recipientEmail}`);
}

afterAll(async () => {
  if (createdEmails.length > 0) {
    await db.delete(users).where(inArray(users.email, createdEmails));
  }
  try {
    const emailSet = new Set(createdEmails);
    const listRes = await fetch(`${config.mailpitApiUrl}/api/v1/messages?limit=200`);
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

describe("Guest-Host Messaging (/api/v1/conversations*)", () => {
  it("AC-P0-7.1: enforces unique (listing_id, guest_id), concurrent create/open, booking_id auto-linking, and host reopening by booking_id", async () => {
    let clock = new Date("2027-09-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => clock });

    const host = await registerAccount(app, "p10-uniq-host", "Hannah Host");
    const guestA = await registerAccount(app, "p10-uniq-guest-a", "Owen Guest");
    const guestB = await registerAccount(app, "p10-uniq-guest-b", "Maya Guest");
    const listing = await createListing(app, host.token, {
      title: `Harbor Loft ${runTag}`,
    });
    const otherListing = await createListing(app, host.token, {
      title: `Pine Cabin ${runTag}`,
    });

    // 1. Guest A opens a brand-new conversation from listing_id -> 201.
    const createRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { listing_id: listing.id },
      { Cookie: guestA.cookie },
    );
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get("cache-control")).toBe("no-store");
    const createdBody = (await createRes.json()) as ConversationResponseDto;
    const convId = createdBody.conversation.id;
    expect(createdBody.conversation.listing_id).toBe(listing.id);
    expect(createdBody.conversation.guest_id).toBe(guestA.userId);
    expect(createdBody.conversation.host_id).toBe(host.userId);
    expect(createdBody.conversation.viewer_role).toBe("guest");
    expect(createdBody.conversation.booking_id).toBeNull();
    expect(createdBody.conversation.booking).toBeNull();
    expect(createdBody.conversation.last_message).toBeNull();
    expect(createdBody.conversation.last_message_at).toBeNull();
    expect(createdBody.conversation.unread_count).toBe(0);
    expect(createdBody.conversation.counterpart.full_name).toBe(host.fullName);
    expect(createdBody.conversation.listing.cover_photo_url).toMatch(/^\/uploads\//);

    // 2. Reopening the same listing (even with explicit booking_id: null) -> 200 with same id.
    const reopenRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { listing_id: listing.id, booking_id: null },
      { Authorization: `Bearer ${guestA.token}` },
    );
    expect(reopenRes.status).toBe(200);
    const reopenedBody = (await reopenRes.json()) as ConversationResponseDto;
    expect(reopenedBody.conversation.id).toBe(convId);

    // 3. Concurrent POST /api/v1/conversations for a brand-new (listing, guestB) pair:
    // exactly one returns 201 and the other returns 200, both with the same conversation id.
    const [raceA, raceB] = await Promise.all([
      sendJson(
        app,
        "POST",
        "/api/v1/conversations",
        { listing_id: listing.id },
        { Authorization: `Bearer ${guestB.token}` },
      ),
      sendJson(
        app,
        "POST",
        "/api/v1/conversations",
        { listing_id: listing.id },
        { Authorization: `Bearer ${guestB.token}` },
      ),
    ]);
    const raceStatuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    expect(raceStatuses).toEqual([200, 201]);
    const raceBodyA = (await raceA.json()) as ConversationResponseDto;
    const raceBodyB = (await raceB.json()) as ConversationResponseDto;
    expect(raceBodyA.conversation.id).toBe(raceBodyB.conversation.id);
    expect(raceBodyA.conversation.id).not.toBe(convId);

    // 4. Guest A creates a booking -> existing conversation automatically links booking_id.
    clock = new Date("2027-09-02T10:00:00.000Z");
    const booking = await createBooking(
      app,
      guestA.token,
      listing.id,
      "2027-09-10",
      "2027-09-13",
    );

    const detailAfterBookingRes = await app.request(`/api/v1/conversations/${convId}`, {
      headers: { Authorization: `Bearer ${guestA.token}` },
    });
    expect(detailAfterBookingRes.status).toBe(200);
    const detailAfterBooking = (await detailAfterBookingRes.json()) as ConversationDetailResponseDto;
    expect(detailAfterBooking.conversation.booking_id).toBe(booking.id);
    expect(detailAfterBooking.conversation.booking).toEqual({
      id: booking.id,
      check_in: "2027-09-10",
      check_out: "2027-09-13",
      status: "pending",
    });

    // 5. Host opens conversation from booking_id -> 200 reusing the exact same conversation id.
    const hostOpenRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { booking_id: booking.id },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(hostOpenRes.status).toBe(200);
    const hostOpenBody = (await hostOpenRes.json()) as ConversationResponseDto;
    expect(hostOpenBody.conversation.id).toBe(convId);
    expect(hostOpenBody.conversation.viewer_role).toBe("host");
    expect(hostOpenBody.conversation.counterpart.id).toBe(guestA.userId);

    // 6. Mismatched listing_id + booking_id returns 400 VALIDATION_ERROR with details.field = listing_id.
    const mismatchRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { booking_id: booking.id, listing_id: otherListing.id },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(mismatchRes.status).toBe(400);
    const mismatchErr = (await mismatchRes.json()) as ErrorResponseBody;
    expect(mismatchErr.error.code).toBe("VALIDATION_ERROR");
    expect(mismatchErr.error.details.field).toBe("listing_id");
  });

  it("AC-P0-7.1: supports two-way messaging (Cookie + Bearer), Mailpit notifications, sorting, and idempotent read receipts", async () => {
    let clock = new Date("2027-09-05T08:00:00.000Z");
    const app = buildTestApp({ now: () => clock });

    const host = await registerAccount(app, "p10-chat-host", "Liam Host");
    const guest = await registerAccount(app, "p10-chat-guest", "Chloe Guest");
    const listingOld = await createListing(app, host.token, {
      title: `Bayview Studio ${runTag}`,
    });
    const listingNew = await createListing(app, host.token, {
      title: `Garden Bungalow ${runTag}`,
    });

    // Create two conversations at T0 and T1.
    const convOld = ((await (
      await sendJson(
        app,
        "POST",
        "/api/v1/conversations",
        { listing_id: listingOld.id },
        { Cookie: guest.cookie },
      )
    ).json()) as ConversationResponseDto).conversation;

    clock = new Date("2027-09-05T08:10:00.000Z");
    const convNew = ((await (
      await sendJson(
        app,
        "POST",
        "/api/v1/conversations",
        { listing_id: listingNew.id },
        { Cookie: guest.cookie },
      )
    ).json()) as ConversationResponseDto).conversation;

    // Before messages, convNew (created later) sorts first.
    const initialListRes = await app.request("/api/v1/conversations", {
      headers: { Cookie: guest.cookie },
    });
    expect(initialListRes.status).toBe(200);
    expect(initialListRes.headers.get("cache-control")).toBe("no-store");
    const initialList = (await initialListRes.json()) as ConversationsListResponseDto;
    expect(initialList.conversations.map((c) => c.id)).toEqual([convNew.id, convOld.id]);

    // Guest sends a message (via Cookie auth) in convOld -> convOld jumps to top, Host gets Mailpit email.
    clock = new Date("2027-09-05T09:00:00.000Z");
    const guestMsgRes = await sendJson(
      app,
      "POST",
      `/api/v1/conversations/${convOld.id}/messages`,
      { body: "  Hi Liam, is early check-in around 1 PM possible?  " },
      { Cookie: guest.cookie },
    );
    expect(guestMsgRes.status).toBe(201);
    expect(guestMsgRes.headers.get("cache-control")).toBe("no-store");
    const guestMsgBody = (await guestMsgRes.json()) as SendConversationMessageResponseDto;
    expect(guestMsgBody.message.body).toBe("Hi Liam, is early check-in around 1 PM possible?");
    expect(guestMsgBody.message.sender_id).toBe(guest.userId);
    expect(guestMsgBody.message.read_at).toBeNull();
    expect(guestMsgBody.conversation.unread_count).toBe(0);
    expect(guestMsgBody.conversation.last_message?.id).toBe(guestMsgBody.message.id);
    expect(guestMsgBody.conversation.last_message_at).toBe("2027-09-05T09:00:00.000Z");

    // Verify Host received Mailpit email with sender, listing, excerpt, and inbox link.
    const hostEmails = await waitForMailpitMessages(host.email, 1);
    expect(hostEmails[0]?.Subject).toContain(guest.fullName);
    expect(hostEmails[0]?.Subject).toContain(listingOld.title);
    expect(hostEmails[0]?.Text).toContain("Hi Liam, is early check-in around 1 PM possible?");
    expect(hostEmails[0]?.Text).toContain(`/inbox/${convOld.id}`);

    // Host inbox shows unread_count = 1 and convOld sorted first.
    const hostListRes = await app.request("/api/v1/conversations", {
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(hostListRes.status).toBe(200);
    const hostList = (await hostListRes.json()) as ConversationsListResponseDto;
    expect(hostList.conversations.map((c) => c.id)).toEqual([convOld.id, convNew.id]);
    expect(hostList.conversations[0]?.unread_count).toBe(1);
    expect(hostList.conversations[0]?.viewer_role).toBe("host");

    // Host replies (via Bearer token) -> Guest gets Mailpit email.
    clock = new Date("2027-09-05T09:05:00.000Z");
    const hostReplyRes = await sendJson(
      app,
      "POST",
      `/api/v1/conversations/${convOld.id}/messages`,
      { body: "Sure Chloe, 1 PM works great!" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(hostReplyRes.status).toBe(201);
    const hostReplyBody = (await hostReplyRes.json()) as SendConversationMessageResponseDto;
    expect(hostReplyBody.message.sender_id).toBe(host.userId);
    expect(hostReplyBody.message.read_at).toBeNull();
    // Host still has 1 unread message from guest because host has not called /read yet.
    expect(hostReplyBody.conversation.unread_count).toBe(1);

    const guestEmails = await waitForMailpitMessages(guest.email, 1);
    expect(guestEmails[0]?.Subject).toContain(host.fullName);
    expect(guestEmails[0]?.Subject).toContain(listingOld.title);
    expect(guestEmails[0]?.Text).toContain("Sure Chloe, 1 PM works great!");
    expect(guestEmails[0]?.Text).toContain(`/inbox/${convOld.id}`);

    // Guest fetches detail: messages ordered chronologically ASC, unread_count = 1.
    const guestDetailBeforeReadRes = await app.request(`/api/v1/conversations/${convOld.id}`, {
      headers: { Cookie: guest.cookie },
    });
    expect(guestDetailBeforeReadRes.status).toBe(200);
    const guestDetailBeforeRead =
      (await guestDetailBeforeReadRes.json()) as ConversationDetailResponseDto;
    expect(guestDetailBeforeRead.conversation.unread_count).toBe(1);
    expect(guestDetailBeforeRead.messages.map((m) => m.id)).toEqual([
      guestMsgBody.message.id,
      hostReplyBody.message.id,
    ]);

    // Guest marks read -> only Host's message gets read_at; Guest's own message remains unread (read_at = null).
    clock = new Date("2027-09-05T09:10:00.000Z");
    const markReadRes = await app.request(`/api/v1/conversations/${convOld.id}/read`, {
      method: "POST",
      headers: { Cookie: guest.cookie },
    });
    expect(markReadRes.status).toBe(200);
    expect(markReadRes.headers.get("cache-control")).toBe("no-store");
    const markReadBody = (await markReadRes.json()) as MarkConversationReadResponseDto;
    expect(markReadBody).toEqual({
      conversation_id: convOld.id,
      marked_count: 1,
      read_at: "2027-09-05T09:10:00.000Z",
    });

    // Calling /read again is idempotent (marked_count = 0).
    clock = new Date("2027-09-05T09:11:00.000Z");
    const markReadSecondRes = await app.request(`/api/v1/conversations/${convOld.id}/read`, {
      method: "POST",
      headers: { Cookie: guest.cookie },
    });
    expect(markReadSecondRes.status).toBe(200);
    const markReadSecondBody = (await markReadSecondRes.json()) as MarkConversationReadResponseDto;
    expect(markReadSecondBody.marked_count).toBe(0);

    // Detail confirms unread_count = 0 and selective read_at update.
    const guestDetailAfterRead = (await (
      await app.request(`/api/v1/conversations/${convOld.id}`, {
        headers: { Cookie: guest.cookie },
      })
    ).json()) as ConversationDetailResponseDto;
    expect(guestDetailAfterRead.conversation.unread_count).toBe(0);
    expect(guestDetailAfterRead.messages[0]?.read_at).toBeNull();
    expect(guestDetailAfterRead.messages[1]?.read_at).toBe("2027-09-05T09:10:00.000Z");
  });

  it("preserves both guest-role and host-role conversations across Guest <-> Host active_mode switches", async () => {
    const app = buildTestApp();

    const dualUser = await registerAccount(app, "p10-dual-user", "Sam Dual");
    const otherHost = await registerAccount(app, "p10-dual-other-host", "Nora Host");
    const otherGuest = await registerAccount(app, "p10-dual-other-guest", "Leo Guest");

    const otherHostListing = await createListing(app, otherHost.token, {
      title: `Cliffside Villa ${runTag}`,
    });
    const dualUserListing = await createListing(app, dualUser.token, {
      title: `Downtown Studio ${runTag}`,
    });

    // Conversation 1: dualUser acts as guest.
    const asGuestConv = ((await (
      await sendJson(
        app,
        "POST",
        "/api/v1/conversations",
        { listing_id: otherHostListing.id },
        { Authorization: `Bearer ${dualUser.token}` },
      )
    ).json()) as ConversationResponseDto).conversation;

    // Conversation 2: dualUser acts as host.
    const asHostConv = ((await (
      await sendJson(
        app,
        "POST",
        "/api/v1/conversations",
        { listing_id: dualUserListing.id },
        { Authorization: `Bearer ${otherGuest.token}` },
      )
    ).json()) as ConversationResponseDto).conversation;

    // Switch dualUser active_mode to host -> inbox still contains both conversations.
    const toHostRes = await sendJson(
      app,
      "PATCH",
      "/api/v1/profile/mode",
      { active_mode: "host" },
      { Authorization: `Bearer ${dualUser.token}` },
    );
    expect(toHostRes.status).toBe(200);

    const listInHostMode = (await (
      await app.request("/api/v1/conversations", {
        headers: { Authorization: `Bearer ${dualUser.token}` },
      })
    ).json()) as ConversationsListResponseDto;
    expect(listInHostMode.conversations.map((c) => c.id).sort()).toEqual(
      [asGuestConv.id, asHostConv.id].sort(),
    );
    expect(
      listInHostMode.conversations.find((c) => c.id === asGuestConv.id)?.viewer_role,
    ).toBe("guest");
    expect(
      listInHostMode.conversations.find((c) => c.id === asHostConv.id)?.viewer_role,
    ).toBe("host");

    // Switch back to guest -> still identical.
    const toGuestRes = await sendJson(
      app,
      "PATCH",
      "/api/v1/profile/mode",
      { active_mode: "guest" },
      { Authorization: `Bearer ${dualUser.token}` },
    );
    expect(toGuestRes.status).toBe(200);

    const listInGuestMode = (await (
      await app.request("/api/v1/conversations", {
        headers: { Authorization: `Bearer ${dualUser.token}` },
      })
    ).json()) as ConversationsListResponseDto;
    expect(listInGuestMode.conversations.map((c) => c.id).sort()).toEqual(
      [asGuestConv.id, asHostConv.id].sort(),
    );
  });

  it("enforces 401/403/404/400 authorization, validation, and privacy across all endpoints (even for confirmed bookings)", async () => {
    const app = buildTestApp();

    const host = await registerAccount(app, "p10-sec-host", "Elena Host", "+1-555-7711223");
    const guest = await registerAccount(app, "p10-sec-guest", "Marcus Guest", "+1-555-8822334");
    const intruder = await registerAccount(
      app,
      "p10-sec-intruder",
      "Victor Intruder",
      "+1-555-9933445",
    );

    const publishedListing = await createListing(app, host.token, {
      title: `Privacy Checked Loft ${runTag}`,
      publish: true,
    });
    const draftListing = await createListing(app, host.token, {
      title: `Unpublished Draft ${runTag}`,
      publish: false,
    });

    // Unauthenticated calls to all 5 endpoints -> 401 UNAUTHORIZED + no-store.
    const unauthRequests: Promise<Response>[] = [
      sendJson(app, "POST", "/api/v1/conversations", { listing_id: publishedListing.id }),
      requestApp(app, "/api/v1/conversations"),
      requestApp(app, `/api/v1/conversations/${randomUUID()}`),
      sendJson(app, "POST", `/api/v1/conversations/${randomUUID()}/messages`, { body: "Hi" }),
      requestApp(app, `/api/v1/conversations/${randomUUID()}/read`, { method: "POST" }),
    ];
    for (const res of await Promise.all(unauthRequests)) {
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("UNAUTHORIZED");
    }

    // Host cannot start a self-conversation on their own listing -> 403 SELF_CONVERSATION_NOT_ALLOWED.
    const selfRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { listing_id: publishedListing.id },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(selfRes.status).toBe(403);
    expect(((await selfRes.json()) as ErrorResponseBody).error.code).toBe(
      "SELF_CONVERSATION_NOT_ALLOWED",
    );

    // Guest cannot start a new conversation on a draft listing -> 400 LISTING_NOT_MESSAGEABLE.
    const draftRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { listing_id: draftListing.id },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(draftRes.status).toBe(400);
    expect(((await draftRes.json()) as ErrorResponseBody).error.code).toBe(
      "LISTING_NOT_MESSAGEABLE",
    );

    // 404 cases for non-existent listing, booking, and conversation.
    const missingListingRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { listing_id: randomUUID() },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(missingListingRes.status).toBe(404);
    expect(((await missingListingRes.json()) as ErrorResponseBody).error.code).toBe(
      "LISTING_NOT_FOUND",
    );

    const missingBookingRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { booking_id: randomUUID() },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(missingBookingRes.status).toBe(404);
    expect(((await missingBookingRes.json()) as ErrorResponseBody).error.code).toBe(
      "BOOKING_NOT_FOUND",
    );

    const missingConvId = randomUUID();
    for (const res of await Promise.all([
      requestApp(app, `/api/v1/conversations/${missingConvId}`, {
        headers: { Authorization: `Bearer ${guest.token}` },
      }),
      sendJson(
        app,
        "POST",
        `/api/v1/conversations/${missingConvId}/messages`,
        { body: "Hello?" },
        { Authorization: `Bearer ${guest.token}` },
      ),
      requestApp(app, `/api/v1/conversations/${missingConvId}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${guest.token}` },
      }),
    ])) {
      expect(res.status).toBe(404);
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("CONVERSATION_NOT_FOUND");
    }

    // Create booking and confirm it so private full_address/check_in_instructions exist in DB.
    const booking = await createBooking(
      app,
      guest.token,
      publishedListing.id,
      "2027-10-10",
      "2027-10-12",
    );
    const confirmRes = await app.request(`/api/v1/host/bookings/${booking.id}/confirm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${host.token}` },
    });
    expect(confirmRes.status).toBe(200);

    // Open conversation from confirmed booking -> 201.
    const openRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { booking_id: booking.id },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(openRes.status).toBe(201);
    const openBody = (await openRes.json()) as ConversationResponseDto;
    const convId = openBody.conversation.id;

    // Third party is blocked with 403 FORBIDDEN on every conversation/booking action.
    for (const res of await Promise.all([
      sendJson(
        app,
        "POST",
        "/api/v1/conversations",
        { booking_id: booking.id },
        { Authorization: `Bearer ${intruder.token}` },
      ),
      requestApp(app, `/api/v1/conversations/${convId}`, {
        headers: { Authorization: `Bearer ${intruder.token}` },
      }),
      sendJson(
        app,
        "POST",
        `/api/v1/conversations/${convId}/messages`,
        { body: "Trying to intrude" },
        { Authorization: `Bearer ${intruder.token}` },
      ),
      requestApp(app, `/api/v1/conversations/${convId}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${intruder.token}` },
      }),
    ])) {
      expect(res.status).toBe(403);
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("FORBIDDEN");
    }

    // Invalid conversation UUIDs -> 400 VALIDATION_ERROR.
    for (const res of await Promise.all([
      requestApp(app, "/api/v1/conversations/not-a-uuid", {
        headers: { Authorization: `Bearer ${guest.token}` },
      }),
      sendJson(
        app,
        "POST",
        "/api/v1/conversations/not-a-uuid/messages",
        { body: "Hello" },
        { Authorization: `Bearer ${guest.token}` },
      ),
      requestApp(app, "/api/v1/conversations/not-a-uuid/read", {
        method: "POST",
        headers: { Authorization: `Bearer ${guest.token}` },
      }),
    ])) {
      expect(res.status).toBe(400);
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
    }

    // Invalid request bodies on POST /conversations -> 400 VALIDATION_ERROR.
    for (const invalidBody of [{}, { listing_id: null, booking_id: null }, "{invalid-json"]) {
      const res = await sendJson(app, "POST", "/api/v1/conversations", invalidBody, {
        Authorization: `Bearer ${guest.token}`,
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
    }

    // Invalid message bodies (missing, wrong type, empty, whitespace-only, >2000 chars, NUL byte)
    // -> 400 VALIDATION_ERROR + field="body".
    for (const invalidMessagePayload of [
      {},
      { body: 123 },
      { body: "" },
      { body: "   \t\n  " },
      { body: "a".repeat(MAX_MESSAGE_BODY_LENGTH + 1) },
      { body: "hello\0world" },
    ]) {
      const res = await sendJson(
        app,
        "POST",
        `/api/v1/conversations/${convId}/messages`,
        invalidMessagePayload,
        { Authorization: `Bearer ${guest.token}` },
      );
      expect(res.status).toBe(400);
      const err = (await res.json()) as ErrorResponseBody;
      expect(err.error.code).toBe("VALIDATION_ERROR");
      expect(err.error.details.field).toBe("body");
      expect(err.error.details.issues?.some((issue) => issue.path === "body")).toBe(true);
    }

    // Exact boundary length (2000 chars) succeeds with 201 and delivers Mailpit email.
    const maxLenRes = await sendJson(
      app,
      "POST",
      `/api/v1/conversations/${convId}/messages`,
      { body: "x".repeat(MAX_MESSAGE_BODY_LENGTH) },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(maxLenRes.status).toBe(201);
    const maxLenBody = (await maxLenRes.json()) as SendConversationMessageResponseDto;
    expect(maxLenBody.message.body).toHaveLength(MAX_MESSAGE_BODY_LENGTH);

    // Unlisting the listing blocks brand-new guests (400 LISTING_NOT_MESSAGEABLE)
    // while allowing an existing participant to reopen (200).
    const unlistRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${publishedListing.id}/status`,
      { status: "unlisted" },
      { Authorization: `Bearer ${host.token}` },
    );
    expect(unlistRes.status).toBe(200);

    const unlistedNewGuestRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { listing_id: publishedListing.id },
      { Authorization: `Bearer ${intruder.token}` },
    );
    expect(unlistedNewGuestRes.status).toBe(400);
    expect(((await unlistedNewGuestRes.json()) as ErrorResponseBody).error.code).toBe(
      "LISTING_NOT_MESSAGEABLE",
    );

    const unlistedReopenRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { listing_id: publishedListing.id },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(unlistedReopenRes.status).toBe(200);
    expect(((await unlistedReopenRes.json()) as ConversationResponseDto).conversation.id).toBe(
      convId,
    );

    // Send a real message and check privacy across all 5 endpoint responses.
    const sendRes = await sendJson(
      app,
      "POST",
      `/api/v1/conversations/${convId}/messages`,
      { body: "Thanks for confirming our stay!" },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(sendRes.status).toBe(201);
    const sendBody = (await sendRes.json()) as SendConversationMessageResponseDto;
    const hostPrivacyEmails = await waitForMailpitMessages(host.email, 3);
    expect(
      hostPrivacyEmails.some((mail) => mail.Text.includes("Thanks for confirming our stay!")),
    ).toBe(true);

    const listBody = (await (
      await app.request("/api/v1/conversations", {
        headers: { Authorization: `Bearer ${guest.token}` },
      })
    ).json()) as ConversationsListResponseDto;
    const detailBody = (await (
      await app.request(`/api/v1/conversations/${convId}`, {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as ConversationDetailResponseDto;
    const readBody = (await (
      await app.request(`/api/v1/conversations/${convId}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as MarkConversationReadResponseDto;

    const secrets = [
      SECRET_ADDRESS,
      SECRET_CHECK_IN,
      host.email,
      guest.email,
      host.phone,
      guest.phone,
    ];
    for (const payload of [openBody, sendBody, listBody, detailBody, readBody]) {
      assertPrivacySafePayload(payload, secrets);
    }
  });

  it("matches contracts/openapi.yaml 1-1 for all 5 conversation endpoints, enums, and DTO keys", async () => {
    const app = buildTestApp();
    const contract = loadOpenApiContract();

    expect(contract.paths["/api/v1/conversations"]?.post?.operationId).toBe(
      "createOrOpenConversation",
    );
    expect(contract.paths["/api/v1/conversations"]?.get?.operationId).toBe("listConversations");
    expect(contract.paths["/api/v1/conversations/{conversationId}"]?.get?.operationId).toBe(
      "getConversationDetail",
    );
    expect(
      contract.paths["/api/v1/conversations/{conversationId}/messages"]?.post?.operationId,
    ).toBe("sendConversationMessage");
    expect(contract.paths["/api/v1/conversations/{conversationId}/read"]?.post?.operationId).toBe(
      "markConversationRead",
    );

    for (const pathKey of [
      "/api/v1/conversations/{conversationId}",
      "/api/v1/conversations/{conversationId}/messages",
      "/api/v1/conversations/{conversationId}/read",
    ]) {
      const op =
        contract.paths[pathKey]?.get ?? contract.paths[pathKey]?.post;
      const paramNames = (op?.parameters ?? []).map((p) => p.name);
      expect(paramNames).toContain("conversationId");
    }

    expect(contract.components.schemas.ConversationRole.enum).toEqual([...CONVERSATION_ROLES]);
    expect(
      Object.keys(contract.components.schemas.CreateOrOpenConversationRequest.properties ?? {}).sort(),
    ).toEqual(["booking_id", "listing_id"]);
    expect(contract.components.schemas.SendConversationMessageRequest.required).toEqual(["body"]);

    // Verify live payloads against OpenAPI required keys for every response & nested DTO.
    const host = await registerAccount(app, "p10-contract-host", "Clara Host");
    const guest = await registerAccount(app, "p10-contract-guest", "Devon Guest");
    const listing = await createListing(app, host.token, {
      title: `Contract Suite ${runTag}`,
    });
    const booking = await createBooking(
      app,
      guest.token,
      listing.id,
      "2027-11-01",
      "2027-11-03",
    );

    const createRes = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { booking_id: booking.id },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(createRes.status).toBe(201);
    const createBody = (await createRes.json()) as ConversationResponseDto;
    const convId = createBody.conversation.id;

    const sendRes = await sendJson(
      app,
      "POST",
      `/api/v1/conversations/${convId}/messages`,
      { body: "Contract parity test message." },
      { Authorization: `Bearer ${guest.token}` },
    );
    expect(sendRes.status).toBe(201);
    const sendBody = (await sendRes.json()) as SendConversationMessageResponseDto;
    await waitForMailpitMessages(host.email, 2);

    const listBody = (await (
      await app.request("/api/v1/conversations", {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as ConversationsListResponseDto;
    const detailBody = (await (
      await app.request(`/api/v1/conversations/${convId}`, {
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as ConversationDetailResponseDto;
    const readBody = (await (
      await app.request(`/api/v1/conversations/${convId}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${host.token}` },
      })
    ).json()) as MarkConversationReadResponseDto;

    const schemas = contract.components.schemas;
    expect(Object.keys(createBody).sort()).toEqual(
      [...(schemas.ConversationResponse.required ?? [])].sort(),
    );
    expect(Object.keys(listBody).sort()).toEqual(
      [...(schemas.ConversationsListResponse.required ?? [])].sort(),
    );
    expect(Object.keys(detailBody).sort()).toEqual(
      [...(schemas.ConversationDetailResponse.required ?? [])].sort(),
    );
    expect(Object.keys(sendBody).sort()).toEqual(
      [...(schemas.SendConversationMessageResponse.required ?? [])].sort(),
    );
    expect(Object.keys(readBody).sort()).toEqual(
      [...(schemas.MarkConversationReadResponse.required ?? [])].sort(),
    );

    const summary = detailBody.conversation;
    expect(Object.keys(summary).sort()).toEqual(
      [...(schemas.ConversationSummary.required ?? [])].sort(),
    );
    expect(Object.keys(summary.listing).sort()).toEqual(
      [...(schemas.BookingListingSummary.required ?? [])].sort(),
    );
    expect(Object.keys(summary.counterpart).sort()).toEqual(
      [...(schemas.ConversationParticipant.required ?? [])].sort(),
    );
    expect(summary.booking).not.toBeNull();
    expect(Object.keys(summary.booking ?? {}).sort()).toEqual(
      [...(schemas.ConversationBookingSummary.required ?? [])].sort(),
    );
    expect(summary.last_message).not.toBeNull();
    expect(Object.keys(summary.last_message ?? {}).sort()).toEqual(
      [...(schemas.ConversationLastMessage.required ?? [])].sort(),
    );
    expect(detailBody.messages.length).toBeGreaterThan(0);
    expect(Object.keys(detailBody.messages[0] ?? {}).sort()).toEqual(
      [...(schemas.ConversationMessage.required ?? [])].sort(),
    );
  });
});
