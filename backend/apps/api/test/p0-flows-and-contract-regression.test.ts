import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  SESSION_COOKIE_NAME,
  detectImageFormat,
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
import type {
  BlockDatesResponseDto,
  HostCalendarMonthResponseDto,
  UnblockDatesResponseDto,
} from "../src/routes/calendar.js";
import type {
  ConversationDetailResponseDto,
  ConversationResponseDto,
  SendConversationMessageResponseDto,
} from "../src/routes/conversations.js";
import type {
  AddFavoriteResponseDto,
  FavoritesListResponseDto,
  RemoveFavoriteResponseDto,
} from "../src/routes/favorites.js";
import type {
  ConfirmHostBookingResponseDto,
  HostBookingResponseDto,
} from "../src/routes/host-bookings.js";
import type { RunMaintenanceResponseDto } from "../src/routes/internal.js";
import type {
  HostListingDto,
  ListingQuoteResponseDto,
  PublicListingDetailResponseDto,
  PublicListingSummaryDto,
} from "../src/routes/listings.js";
import type {
  MarkNotificationReadResponseDto,
  NotificationsListResponseDto,
  UnreadNotificationCountResponseDto,
} from "../src/routes/notifications.js";
import type {
  CreateBookingReviewResponseDto,
  HostReviewsResponseDto,
  ReplyToReviewResponseDto,
} from "../src/routes/reviews.js";

const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "options", "head"] as const;
const ROUTE_HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

interface OpenApiSecurityScheme {
  readonly type: string;
  readonly scheme?: string;
  readonly in?: string;
  readonly name?: string;
}

interface OpenApiSchemaObject {
  readonly type?: string;
  readonly enum?: readonly unknown[];
  readonly additionalProperties?: boolean;
  readonly properties?: Record<string, unknown>;
  readonly required?: readonly string[];
}

interface OpenApiOperationObject {
  readonly operationId?: string;
  readonly tags?: readonly string[];
  readonly responses?: Record<string, unknown>;
}

interface OpenApiDoc {
  readonly openapi: string;
  readonly paths: Record<string, Record<string, OpenApiOperationObject>>;
  readonly components: {
    readonly securitySchemes: Record<string, OpenApiSecurityScheme>;
    readonly schemas: Record<string, OpenApiSchemaObject>;
    readonly [section: string]: Record<string, unknown>;
  };
}

interface ErrorResponseBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details: Record<string, unknown>;
  };
}

interface AuthUserDto {
  readonly id: string;
  readonly email: string;
  readonly full_name: string;
  readonly phone: string | null;
  readonly bio: string | null;
  readonly avatar_url: string | null;
  readonly active_mode: "guest" | "host";
}

interface AuthResponseBody {
  readonly user: AuthUserDto;
  readonly token: string;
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

interface PublicSearchResponseBody {
  readonly listings: PublicListingSummaryDto[];
  readonly total: number;
}

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

const VALID_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0xff, 0xd9,
]);

const config = parseConfig();
// Pool size >= 6 so parallel confirm requests execute concurrently against PostgreSQL.
const { pool, db } = createDbPool(config.testDatabaseUrl, { max: 6 });
const tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-airbnb-p0-regression-test-"));
const createdEmails: string[] = [];
const createdMailpitIds = new Set<string>();

const runTag = `p0r${randomUUID().slice(0, 8)}`;

function uniqueEmail(prefix: string): string {
  const email = `${prefix}-${runTag}-${randomUUID().slice(0, 8)}@example.com`;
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

function bearerHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

function cookieHeaders(cookie: string): Record<string, string> {
  return { Cookie: cookie };
}

async function sendJson(
  app: ReturnType<typeof createApp>,
  method: "POST" | "PUT" | "PATCH" | "DELETE",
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
  password = "Password123!",
): Promise<RegisteredAccount> {
  const email = uniqueEmail(prefix);
  const res = await sendJson(app, "POST", "/api/v1/auth/register", {
    email,
    password,
    full_name: fullName,
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as AuthResponseBody;
  expect(body.user.active_mode).toBe("guest");
  return {
    userId: body.user.id,
    email,
    fullName,
    token: body.token,
    cookie: extractCookiePair(res.headers.get("set-cookie")),
  };
}

async function loginAccount(
  app: ReturnType<typeof createApp>,
  email: string,
  password = "Password123!",
): Promise<{ readonly token: string; readonly cookie: string; readonly user: AuthUserDto }> {
  const res = await sendJson(app, "POST", "/api/v1/auth/login", {
    email,
    password,
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as AuthResponseBody;
  return {
    token: body.token,
    cookie: extractCookiePair(res.headers.get("set-cookie")),
    user: body.user,
  };
}

async function uploadListingPhoto(
  app: ReturnType<typeof createApp>,
  listingId: string,
  authHeaders: Record<string, string>,
  filename: string,
  bytes: Uint8Array = VALID_PNG_BYTES,
  mimeType = "image/png",
): Promise<HostListingDto["photos"][number]> {
  const form = new FormData();
  form.append("photo", new File([bytes], filename, { type: mimeType }));
  const res = await app.request(`/api/v1/host/listings/${listingId}/photos`, {
    method: "POST",
    headers: authHeaders,
    body: form,
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { photo: HostListingDto["photos"][number] };
  return body.photo;
}

async function createPublishedListing(
  app: ReturnType<typeof createApp>,
  hostAuth: Record<string, string>,
  overrides: {
    readonly title: string;
    readonly city: string;
    readonly neighborhood?: string;
    readonly property_type?: "apartment" | "house" | "studio" | "villa" | "private_room";
    readonly full_address: string;
    readonly check_in_instructions: string | null;
    readonly max_guests?: number;
    readonly nightly_price_cents?: number;
    readonly cleaning_fee_cents?: number;
    readonly min_nights?: number;
    readonly cancellation_policy?: CancellationPolicy;
    readonly amenities?: readonly string[];
  },
): Promise<HostListingDto> {
  const createRes = await sendJson(
    app,
    "POST",
    "/api/v1/host/listings",
    {
      title: overrides.title,
      description: "Sunlit local stay designed for cross-platform regression verification.",
      property_type: overrides.property_type ?? "apartment",
      city: overrides.city,
      neighborhood: overrides.neighborhood ?? "Harbor District",
      full_address: overrides.full_address,
      check_in_instructions: overrides.check_in_instructions,
      house_rules: "Quiet hours after 10 PM.",
      max_guests: overrides.max_guests ?? 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1.5,
      amenities: overrides.amenities ?? ["wifi", "kitchen", "ac", "workspace"],
      nightly_price_cents: overrides.nightly_price_cents ?? 15_000,
      cleaning_fee_cents: overrides.cleaning_fee_cents ?? 3_500,
      min_nights: overrides.min_nights ?? 2,
      cancellation_policy: overrides.cancellation_policy ?? "moderate",
    },
    hostAuth,
  );
  expect(createRes.status).toBe(201);
  const created = ((await createRes.json()) as { listing: HostListingDto }).listing;
  await uploadListingPhoto(app, created.id, hostAuth, "cover.png");

  const publishRes = await sendJson(
    app,
    "PATCH",
    `/api/v1/host/listings/${created.id}/status`,
    { status: "published" },
    hostAuth,
  );
  expect(publishRes.status).toBe(200);
  return ((await publishRes.json()) as { listing: HostListingDto }).listing;
}

async function waitForMailpitMessage(
  recipientEmail: string,
  subjectPattern: RegExp,
  options: { readonly excludeIds?: ReadonlySet<string>; readonly timeoutMs?: number } = {},
): Promise<MailpitMessageDetail> {
  const timeoutMs = options.timeoutMs ?? 5_000;
  const deadline = Date.now() + timeoutMs;
  const target = recipientEmail.toLowerCase();

  while (Date.now() < deadline) {
    const listRes = await fetch(`${config.mailpitApiUrl}/api/v1/messages?limit=500`);
    expect(listRes.ok).toBe(true);
    const listBody = (await listRes.json()) as MailpitMessagesResponse;
    const match = listBody.messages.find(
      (msg) =>
        !(options.excludeIds?.has(msg.ID) ?? false) &&
        msg.To.some((addr) => addr.Address.toLowerCase() === target) &&
        subjectPattern.test(msg.Subject),
    );
    if (match) {
      createdMailpitIds.add(match.ID);
      const detailRes = await fetch(`${config.mailpitApiUrl}/api/v1/message/${match.ID}`);
      expect(detailRes.ok).toBe(true);
      return (await detailRes.json()) as MailpitMessageDetail;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(
    `Timed out waiting for Mailpit message to ${recipientEmail} matching ${subjectPattern.toString()}`,
  );
}

function normalizeOpenApiPathToHono(openApiPath: string): string {
  if (openApiPath === "/uploads/{path}") {
    return "/uploads/*";
  }
  return openApiPath.replaceAll(/\{([^}]+)\}/g, ":$1");
}

function normalizeHonoRoutePath(routePath: string): string {
  if (routePath.length > 1 && routePath.endsWith("/")) {
    return routePath.slice(0, -1);
  }
  return routePath;
}

function collectRefs(node: unknown, refs: Set<string>): void {
  if (node === null || typeof node !== "object") {
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectRefs(item, refs);
    }
    return;
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === "$ref" && typeof value === "string") {
      refs.add(value);
    } else {
      collectRefs(value, refs);
    }
  }
}

afterAll(async () => {
  try {
    if (createdEmails.length > 0) {
      // Deleting users cascades to sessions, listings, photos, blocked_dates, bookings,
      // conversations, messages, notifications, favorites, reviews, and password reset tokens.
      await db.delete(users).where(inArray(users.email, createdEmails));

      // Sweep every Mailpit message addressed to any account created by this suite, not just polled ones.
      try {
        const createdEmailSet = new Set(createdEmails);
        const listRes = await fetch(`${config.mailpitApiUrl}/api/v1/messages?limit=500`);
        if (listRes.ok) {
          const listBody = (await listRes.json()) as MailpitMessagesResponse;
          for (const msg of listBody.messages) {
            if (msg.To.some((addr) => createdEmailSet.has(addr.Address.toLowerCase()))) {
              createdMailpitIds.add(msg.ID);
            }
          }
        }
      } catch {
        // Ignore Mailpit listing errors when container is shutting down.
      }
    }
    if (createdMailpitIds.size > 0) {
      try {
        await fetch(`${config.mailpitApiUrl}/api/v1/messages`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: [...createdMailpitIds] }),
        });
      } catch {
        // Ignore Mailpit cleanup errors when container is shutting down.
      }
    }
  } finally {
    fs.rmSync(tempUploadsDir, { recursive: true, force: true });
    await pool.end();
  }
});

describe("Suite 1 — 1-to-1 OpenAPI contract verification (contracts/openapi.yaml vs createApp)", () => {
  it("validates OpenAPI 3.1 structure, auth schemes, strict schemas, $ref integrity, and 54 live routes", async () => {
    const doc = loadOpenApiContract();

    expect(doc.openapi).toMatch(/^3\.1\.\d+$/);

    // Security schemes cover both mobile Bearer tokens and web HttpOnly cookies.
    expect(doc.components.securitySchemes.bearerAuth).toMatchObject({
      type: "http",
      scheme: "bearer",
    });
    expect(doc.components.securitySchemes.cookieAuth).toMatchObject({
      type: "apiKey",
      in: "cookie",
      name: SESSION_COOKIE_NAME,
    });

    const openApiPaths = Object.keys(doc.paths);
    expect(openApiPaths).toHaveLength(48);

    const openApiRouteKeys = new Set<string>();
    const operationIds = new Set<string>();

    for (const [openApiPath, pathItem] of Object.entries(doc.paths)) {
      for (const method of HTTP_METHODS) {
        const operation = pathItem[method];
        if (!operation) {
          continue;
        }
        expect(typeof operation.operationId).toBe("string");
        const operationId = operation.operationId ?? "";
        expect(operationId.length).toBeGreaterThan(0);
        expect(operationIds.has(operationId)).toBe(false);
        operationIds.add(operationId);

        const normalizedPath = normalizeOpenApiPathToHono(openApiPath);
        openApiRouteKeys.add(`${method.toUpperCase()} ${normalizedPath}`);
      }
    }

    expect(openApiRouteKeys.size).toBe(54);
    expect(operationIds.size).toBe(54);

    // Verify all 107 component schemas enforce strict shapes and valid $ref targets.
    const schemaEntries = Object.entries(doc.components.schemas);
    expect(schemaEntries).toHaveLength(107);

    for (const [schemaName, schema] of schemaEntries) {
      if (schema.type === "object") {
        expect(
          schema.additionalProperties,
          `Schema ${schemaName} must set additionalProperties: false`,
        ).toBe(false);
        expect(schema.properties, `Schema ${schemaName} must define properties`).toBeDefined();
        if (schema.required && schema.properties) {
          for (const requiredField of schema.required) {
            expect(
              Object.hasOwn(schema.properties, requiredField),
              `Schema ${schemaName} lists required field "${requiredField}" missing from properties`,
            ).toBe(true);
          }
        }
      } else if (schema.type === "string") {
        expect(
          Array.isArray(schema.enum) && schema.enum.length > 0,
          `String schema ${schemaName} must define a non-empty enum`,
        ).toBe(true);
      }
    }

    const allRefs = new Set<string>();
    collectRefs(doc, allRefs);
    expect(allRefs.size).toBeGreaterThan(0);
    for (const ref of allRefs) {
      expect(ref.startsWith("#/components/")).toBe(true);
      const segments = ref.slice("#/components/".length).split("/");
      expect(segments).toHaveLength(2);
      const [section, key] = segments;
      const sectionObj = section ? doc.components[section] : undefined;
      expect(sectionObj, `Missing components section for ${ref}`).toBeDefined();
      expect(
        key !== undefined && sectionObj !== undefined && Object.hasOwn(sectionObj, key),
        `Unresolved OpenAPI $ref: ${ref}`,
      ).toBe(true);
    }

    // Compare 1-to-1 against all HTTP endpoints registered on the live Hono app.
    const app = buildTestApp();
    const liveRouteKeys = new Set<string>();
    for (const route of app.routes) {
      const upperMethod = route.method.toUpperCase();
      if (!ROUTE_HTTP_METHODS.has(upperMethod)) {
        continue;
      }
      liveRouteKeys.add(`${upperMethod} ${normalizeHonoRoutePath(route.path)}`);
    }

    const missingInApp = [...openApiRouteKeys].filter((key) => !liveRouteKeys.has(key)).sort();
    const undocumentedInOpenApi = [...liveRouteKeys]
      .filter((key) => !openApiRouteKeys.has(key))
      .sort();

    expect(missingInApp).toEqual([]);
    expect(undocumentedInOpenApi).toEqual([]);
    expect(liveRouteKeys.size).toBe(54);

    // Smoke-check live /health response matches HealthResponse.
    const healthRes = await app.request("/health");
    expect(healthRes.status).toBe(200);
    const healthBody = (await healthRes.json()) as {
      status: string;
      database: string;
      mailer: { host: string; port: number };
      timestamp: string;
    };
    expect(healthBody.status).toBe("ok");
    expect(healthBody.database).toBe("connected");
    expect(healthBody.mailer.port).toBe(config.smtpPort);
    expect(Number.isFinite(Date.parse(healthBody.timestamp))).toBe(true);
  });
});

describe("Suite 2 — Cross-platform P0 Flows 1, 2 & 3 (AC-P0-1.1..5.6, Cookie + Bearer)", () => {
  it("verifies auth/profile/mode/reset, host listing/calendar/search/quote, concurrent confirm race, privacy unlock & expiry", async () => {
    // Anchor in 2030 so unscoped maintenance calls in parallel test suites (2027-2029) never collide.
    const baseNow = new Date("2030-03-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => baseNow });

    // =========================================================================
    // Flow 1 (AC-P0-1.1 .. AC-P0-1.4): Auth, duplicate check, profile/avatar, mode switch & reset
    // =========================================================================
    const hostA = await registerAccount(app, "f1-host-a", "Elena Host");
    const guestA = await registerAccount(app, "f1-guest-a", "Marcus Guest");
    const guestB = await registerAccount(app, "f1-guest-b", "Sofia Guest");
    const guestC = await registerAccount(app, "f1-guest-c", "Noah Guest");

    // Duplicate email (case-insensitive) must return 409 EMAIL_ALREADY_EXISTS.
    const dupRes = await sendJson(app, "POST", "/api/v1/auth/register", {
      email: guestA.email.toUpperCase(),
      password: "Password123!",
      full_name: "Duplicate Marcus",
    });
    expect(dupRes.status).toBe(409);
    const dupBody = (await dupRes.json()) as ErrorResponseBody;
    expect(dupBody.error.code).toBe("EMAIL_ALREADY_EXISTS");

    // Short password rejected with 400.
    const shortPwdRes = await sendJson(app, "POST", "/api/v1/auth/register", {
      email: uniqueEmail("f1-short"),
      password: "short",
      full_name: "Short Password",
    });
    expect(shortPwdRes.status).toBe(400);

    // Log in Guest A and Guest B with a second session to simulate iOS Bearer alongside Web Cookie.
    const guestAIos = await loginAccount(app, guestA.email);
    const guestBIos = await loginAccount(app, guestB.email);
    const hostAndroidAuth = bearerHeaders(hostA.token);
    const guestAWebAuth = cookieHeaders(guestA.cookie);
    const guestAIosAuth = bearerHeaders(guestAIos.token);
    const guestBWebAuth = cookieHeaders(guestB.cookie);
    const guestBIosAuth = bearerHeaders(guestBIos.token);

    // Update Guest A profile via Web Cookie and upload both JPEG and PNG avatars; verify cross-platform read.
    const updateProfileRes = await sendJson(
      app,
      "PATCH",
      "/api/v1/profile",
      {
        full_name: "Marcus Chen Updated",
        phone: "+1 512 555 0199",
        bio: "Frequent traveler verifying Web + iOS + Android sync.",
      },
      guestAWebAuth,
    );
    expect(updateProfileRes.status).toBe(200);

    const jpegForm = new FormData();
    jpegForm.append("avatar", new File([VALID_JPEG_BYTES], "avatar.jpg", { type: "image/jpeg" }));
    const jpegAvatarRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: guestAWebAuth,
      body: jpegForm,
    });
    expect(jpegAvatarRes.status).toBe(200);
    const jpegAvatarBody = (await jpegAvatarRes.json()) as { user: AuthUserDto };
    expect(jpegAvatarBody.user.avatar_url).toMatch(/^\/uploads\/avatars\/.+\.jpg$/);

    const jpegFetchRes = await app.request(jpegAvatarBody.user.avatar_url ?? "");
    expect(jpegFetchRes.status).toBe(200);
    expect(jpegFetchRes.headers.get("content-type")).toBe("image/jpeg");

    const pngForm = new FormData();
    pngForm.append("avatar", new File([VALID_PNG_BYTES], "avatar.png", { type: "image/png" }));
    const pngAvatarRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: guestAWebAuth,
      body: pngForm,
    });
    expect(pngAvatarRes.status).toBe(200);
    const pngAvatarBody = (await pngAvatarRes.json()) as { user: AuthUserDto };
    expect(pngAvatarBody.user.avatar_url).toMatch(/^\/uploads\/avatars\/.+\.png$/);

    const pngFetchRes = await app.request(pngAvatarBody.user.avatar_url ?? "");
    expect(pngFetchRes.status).toBe(200);
    expect(pngFetchRes.headers.get("content-type")).toBe("image/png");
    const pngFetchBytes = new Uint8Array(await pngFetchRes.arrayBuffer());
    expect(detectImageFormat(pngFetchBytes)?.ext).toBe(".png");

    // iOS Bearer session sees the exact updated profile and avatar URL immediately (AC-P0-1.3).
    const iosProfileRes = await app.request("/api/v1/profile", { headers: guestAIosAuth });
    expect(iosProfileRes.status).toBe(200);
    const iosProfileBody = (await iosProfileRes.json()) as { user: AuthUserDto };
    expect(iosProfileBody.user.full_name).toBe("Marcus Chen Updated");
    expect(iosProfileBody.user.phone).toBe("+1 512 555 0199");
    expect(iosProfileBody.user.bio).toBe("Frequent traveler verifying Web + iOS + Android sync.");
    expect(iosProfileBody.user.avatar_url).toBe(pngAvatarBody.user.avatar_url);

    // Switch Host A to host mode; switch Guest A to host mode and confirm cross-user profile edit is 403.
    const hostModeRes = await sendJson(
      app,
      "PATCH",
      "/api/v1/profile/mode",
      { active_mode: "host" },
      hostAndroidAuth,
    );
    expect(hostModeRes.status).toBe(200);
    expect(((await hostModeRes.json()) as { user: AuthUserDto }).user.active_mode).toBe("host");

    const guestAToHostRes = await sendJson(
      app,
      "PATCH",
      "/api/v1/profile/mode",
      { active_mode: "host" },
      guestAWebAuth,
    );
    expect(guestAToHostRes.status).toBe(200);

    const forbiddenProfileEdit = await sendJson(
      app,
      "PATCH",
      `/api/v1/users/${hostA.userId}/profile`,
      { full_name: "Hijacked Host" },
      guestAWebAuth,
    );
    expect(forbiddenProfileEdit.status).toBe(403);

    // Password reset via Mailpit (AC-P0-1.2) on Guest C: old token revoked, new password works, code single-use.
    const forgotRes = await sendJson(app, "POST", "/api/v1/auth/forgot-password", {
      email: guestC.email,
    });
    expect(forgotRes.status).toBe(200);

    const resetEmail = await waitForMailpitMessage(guestC.email, /reset/i);
    const resetCodeMatch = /Reset code:\s*([0-9a-f]{32})/i.exec(resetEmail.Text);
    expect(resetCodeMatch).not.toBeNull();
    const resetCode = resetCodeMatch?.[1] ?? "";
    expect(resetCode).toHaveLength(32);

    const newGuestCPassword = "ResetPassword456!";
    const resetRes = await sendJson(app, "POST", "/api/v1/auth/reset-password", {
      token: resetCode,
      new_password: newGuestCPassword,
    });
    expect(resetRes.status).toBe(200);

    // Previous session of Guest C was revoked on reset.
    const revokedMeRes = await app.request("/api/v1/auth/me", {
      headers: bearerHeaders(guestC.token),
    });
    expect(revokedMeRes.status).toBe(401);

    // Reusing the reset code a second time must be rejected (409).
    const reuseResetRes = await sendJson(app, "POST", "/api/v1/auth/reset-password", {
      token: resetCode,
      new_password: "AnotherPassword789!",
    });
    expect(reuseResetRes.status).toBe(409);

    // Guest C logs in with the new password.
    const guestCRelogin = await loginAccount(app, guestC.email, newGuestCPassword);
    const guestCAuth = bearerHeaders(guestCRelogin.token);

    // =========================================================================
    // Flow 2 (AC-P0-2.1..2.3, AC-P0-3.1..3.3, AC-P0-4.1..4.3): Listing, photos, calendar & search
    // =========================================================================
    const uniqueCity = `Bayview-${runTag}`;
    const secretAddress = `401 Harbor Lantern Way ${runTag}, Suite 8`;
    const secretCheckIn = `Smartlock #8842 beside brass lantern ${runTag}`;

    // Android Bearer Host A creates a draft listing.
    const createDraftRes = await sendJson(
      app,
      "POST",
      "/api/v1/host/listings",
      {
        title: `Harbor Lantern Loft ${runTag}`,
        description: "Architectural loft overlooking the bay with natural cedar interiors.",
        property_type: "apartment",
        city: uniqueCity,
        neighborhood: "Old Wharf",
        full_address: secretAddress,
        check_in_instructions: secretCheckIn,
        house_rules: "No parties. Quiet hours after 10 PM.",
        max_guests: 4,
        bedrooms: 2,
        beds: 2,
        bathrooms: 1.5,
        amenities: ["wifi", "kitchen", "ac", "workspace"],
        nightly_price_cents: 15_000,
        cleaning_fee_cents: 3_500,
        min_nights: 2,
        cancellation_policy: "moderate",
      },
      hostAndroidAuth,
    );
    expect(createDraftRes.status).toBe(201);
    const draftListing = ((await createDraftRes.json()) as { listing: HostListingDto }).listing;
    expect(draftListing.status).toBe("draft");

    // Publishing without photos must fail with 400 (AC-P0-2.1).
    const publishNoPhotoRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${draftListing.id}/status`,
      { status: "published" },
      hostAndroidAuth,
    );
    expect(publishNoPhotoRes.status).toBe(400);

    // Upload 2 PNG photos, promote photo 2 to cover (sort_order = 0), verify /uploads/* serves both.
    const photo1 = await uploadListingPhoto(app, draftListing.id, hostAndroidAuth, "photo-1.png");
    const photo2 = await uploadListingPhoto(app, draftListing.id, hostAndroidAuth, "photo-2.png");
    expect(photo1.sort_order).toBe(0);
    expect(photo2.sort_order).toBe(1);

    const setCoverRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${draftListing.id}/photos/${photo2.id}/cover`,
      undefined,
      hostAndroidAuth,
    );
    expect(setCoverRes.status).toBe(200);
    const reorderedBody = (await setCoverRes.json()) as { listing: HostListingDto };
    expect(reorderedBody.listing.photos[0]?.id).toBe(photo2.id);
    expect(reorderedBody.listing.photos[0]?.sort_order).toBe(0);

    for (const photo of reorderedBody.listing.photos) {
      expect(photo.url).toMatch(/^\/uploads\/listings\/.+\.png$/);
      const photoRes = await app.request(photo.url);
      expect(photoRes.status).toBe(200);
      expect(photoRes.headers.get("content-type")).toBe("image/png");
    }

    // Publish succeeds now that photos exist (AC-P0-2.2, AC-P0-2.3).
    const publishRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${draftListing.id}/status`,
      { status: "published" },
      hostAndroidAuth,
    );
    expect(publishRes.status).toBe(200);
    const publishedListing = ((await publishRes.json()) as { listing: HostListingDto }).listing;
    expect(publishedListing.status).toBe("published");

    // Create a second listing in the same city and unlist it to confirm public search excludes unlisted.
    const unlistedCandidate = await createPublishedListing(app, hostAndroidAuth, {
      title: `Hidden Cove Loft ${runTag}`,
      city: uniqueCity,
      full_address: `999 Hidden Lane ${runTag}`,
      check_in_instructions: "Hidden key",
      nightly_price_cents: 12_000,
      cleaning_fee_cents: 2_000,
    });
    const unlistRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${unlistedCandidate.id}/status`,
      { status: "unlisted" },
      hostAndroidAuth,
    );
    expect(unlistRes.status).toBe(200);

    // Even in host mode, Guest A cannot edit Host A's listing or block its calendar (403, AC-P0-1.4 / AC-P0-3.3).
    const forbiddenListingPatch = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${publishedListing.id}`,
      { title: "Unauthorized Edit" },
      guestAWebAuth,
    );
    expect(forbiddenListingPatch.status).toBe(403);

    const forbiddenBlockRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${publishedListing.id}/calendar/blocked-dates`,
      { start_date: "2030-03-21", end_date: "2030-03-22", reason: "Unauthorized" },
      guestAWebAuth,
    );
    expect(forbiddenBlockRes.status).toBe(403);

    // Switch Guest A back to guest mode and verify session remains active.
    const guestABackRes = await sendJson(
      app,
      "PATCH",
      "/api/v1/profile/mode",
      { active_mode: "guest" },
      guestAWebAuth,
    );
    expect(guestABackRes.status).toBe(200);
    expect(((await guestABackRes.json()) as { user: AuthUserDto }).user.active_mode).toBe("guest");

    // Host A blocks [2030-03-21, 2030-03-22], verifies calendar, unblocks 2030-03-22, then re-blocks both (AC-P0-3.1).
    const blockRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${publishedListing.id}/calendar/blocked-dates`,
      { start_date: "2030-03-21", end_date: "2030-03-22", reason: "Seasonal inspection" },
      hostAndroidAuth,
    );
    expect(blockRes.status).toBe(200);
    const blockBody = (await blockRes.json()) as BlockDatesResponseDto;
    expect(blockBody.blocked_dates.map((d) => d.blocked_date).sort()).toEqual([
      "2030-03-21",
      "2030-03-22",
    ]);

    const unblockRes = await app.request(
      `/api/v1/host/listings/${publishedListing.id}/calendar/blocked-dates?start_date=2030-03-22&end_date=2030-03-22`,
      { method: "DELETE", headers: hostAndroidAuth },
    );
    expect(unblockRes.status).toBe(200);
    const unblockBody = (await unblockRes.json()) as UnblockDatesResponseDto;
    expect(unblockBody.unblocked_dates).toEqual(["2030-03-22"]);

    const reblockRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${publishedListing.id}/calendar/blocked-dates`,
      { start_date: "2030-03-21", end_date: "2030-03-22", reason: "Seasonal inspection" },
      hostAndroidAuth,
    );
    expect(reblockRes.status).toBe(200);

    const hostCalendarRes = await app.request(
      `/api/v1/host/listings/${publishedListing.id}/calendar?month=2030-03`,
      { headers: hostAndroidAuth },
    );
    expect(hostCalendarRes.status).toBe(200);
    const hostCalendarBody = (await hostCalendarRes.json()) as HostCalendarMonthResponseDto;
    const blockedSet = new Set(
      hostCalendarBody.days.filter((d) => d.status === "blocked").map((d) => d.date),
    );
    expect(blockedSet.has("2030-03-21")).toBe(true);
    expect(blockedSet.has("2030-03-22")).toBe(true);

    // Web Cookie Guest A searches with combined filters (AC-P0-4.1).
    const searchParams = new URLSearchParams({
      q: uniqueCity,
      check_in: "2030-03-11",
      check_out: "2030-03-13",
      guests: "2",
      min_price_cents: "10000",
      max_price_cents: "20000",
      property_type: "apartment",
      amenities: "wifi,kitchen",
      sort: "price_asc",
    });
    const searchRes = await app.request(`/api/v1/listings?${searchParams.toString()}`, {
      headers: guestAWebAuth,
    });
    expect(searchRes.status).toBe(200);
    const searchText = await searchRes.text();
    expect(searchText).not.toContain(secretAddress);
    expect(searchText).not.toContain(secretCheckIn);
    const searchBody = JSON.parse(searchText) as PublicSearchResponseBody;
    expect(searchBody.listings.map((item) => item.id)).toEqual([publishedListing.id]);

    // Search overlapping blocked dates excludes the listing (AC-P0-4.1).
    const blockedSearchRes = await app.request(
      `/api/v1/listings?q=${encodeURIComponent(uniqueCity)}&check_in=2030-03-20&check_out=2030-03-22&guests=2`,
      { headers: guestAWebAuth },
    );
    expect(blockedSearchRes.status).toBe(200);
    const blockedSearchBody = (await blockedSearchRes.json()) as PublicSearchResponseBody;
    expect(blockedSearchBody.listings).toHaveLength(0);

    // Search violating min_nights (1 night < 2) excludes the listing.
    const shortStaySearchRes = await app.request(
      `/api/v1/listings?q=${encodeURIComponent(uniqueCity)}&check_in=2030-03-11&check_out=2030-03-12&guests=2`,
      { headers: guestAWebAuth },
    );
    expect(shortStaySearchRes.status).toBe(200);
    const shortStaySearchBody = (await shortStaySearchRes.json()) as PublicSearchResponseBody;
    expect(shortStaySearchBody.listings).toHaveLength(0);

    // Quote formula: 2 nights * $150 + $35 cleaning = $335 (33500 cents) (AC-P0-4.2).
    const quoteRes = await app.request(
      `/api/v1/listings/${publishedListing.id}/quote?check_in=2030-03-11&check_out=2030-03-13&guests=2`,
      { headers: guestAWebAuth },
    );
    expect(quoteRes.status).toBe(200);
    const quoteBody = (await quoteRes.json()) as ListingQuoteResponseDto;
    expect(quoteBody.quote.available).toBe(true);
    expect(quoteBody.quote.nights).toBe(2);
    expect(quoteBody.quote.subtotal_cents).toBe(30_000);
    expect(quoteBody.quote.cleaning_fee_cents).toBe(3_500);
    expect(quoteBody.quote.total_price_cents).toBe(33_500);

    // Public detail hides full_address and check_in_instructions for guests & anonymous callers, while host sees them (AC-P0-4.3).
    const anonDetailRes = await app.request(
      `/api/v1/listings/${publishedListing.id}?month=2030-03`,
    );
    expect(anonDetailRes.status).toBe(200);
    const anonDetailText = await anonDetailRes.text();
    expect(anonDetailText).not.toContain(secretAddress);
    expect(anonDetailText).not.toContain(secretCheckIn);

    const publicDetailRes = await app.request(
      `/api/v1/listings/${publishedListing.id}?month=2030-03`,
      { headers: guestAWebAuth },
    );
    expect(publicDetailRes.status).toBe(200);
    const publicDetailText = await publicDetailRes.text();
    expect(publicDetailText).not.toContain(secretAddress);
    expect(publicDetailText).not.toContain(secretCheckIn);
    const publicDetailBody = JSON.parse(publicDetailText) as PublicListingDetailResponseDto;
    expect("full_address" in publicDetailBody.listing).toBe(false);
    expect("check_in_instructions" in publicDetailBody.listing).toBe(false);
    expect(publicDetailBody.calendar.unavailable_dates).toContain("2030-03-21");

    const hostPublicDetailRes = await app.request(
      `/api/v1/listings/${publishedListing.id}?month=2030-03`,
      { headers: hostAndroidAuth },
    );
    expect(hostPublicDetailRes.status).toBe(200);
    const hostPublicDetailBody = (await hostPublicDetailRes.json()) as PublicListingDetailResponseDto;
    expect(hostPublicDetailBody.listing.full_address).toBe(secretAddress);
    expect(hostPublicDetailBody.listing.check_in_instructions).toBe(secretCheckIn);

    // =========================================================================
    // Flow 3 (AC-P0-5.1 .. AC-P0-5.6 & AC-P0-3.2): Booking guards, race, unlock, adjacent, expiry
    // =========================================================================
    // Guard 1: Host cannot book own listing (403).
    const selfBookRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2030-03-11",
        check_out: "2030-03-13",
        guests_count: 2,
      },
      hostAndroidAuth,
    );
    expect(selfBookRes.status).toBe(403);

    // Guard 2: Guests > max_guests (400).
    const overGuestsRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2030-03-11",
        check_out: "2030-03-13",
        guests_count: 5,
      },
      guestAWebAuth,
    );
    expect(overGuestsRes.status).toBe(400);

    // Guard 3: Nights < min_nights (400).
    const underMinNightsRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2030-03-11",
        check_out: "2030-03-12",
        guests_count: 2,
      },
      guestAWebAuth,
    );
    expect(underMinNightsRes.status).toBe(400);

    // Guard 4: Overlaps blocked_dates (409).
    const blockedBookRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2030-03-20",
        check_out: "2030-03-22",
        guests_count: 2,
      },
      guestAWebAuth,
    );
    expect(blockedBookRes.status).toBe(409);

    // Guard 5: Booking an unlisted listing is rejected (400).
    const unlistedBookRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: unlistedCandidate.id,
        check_in: "2030-03-11",
        check_out: "2030-03-13",
        guests_count: 2,
      },
      guestAWebAuth,
    );
    expect(unlistedBookRes.status).toBe(400);

    // Guest A (Web Cookie) and Guest B (Web Cookie) both submit pending requests for [2030-03-11, 2030-03-13).
    const bookingARes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2030-03-11",
        check_out: "2030-03-13",
        guests_count: 2,
        guest_note: "Arriving by evening ferry.",
      },
      guestAWebAuth,
    );
    expect(bookingARes.status).toBe(201);
    const bookingAText = await bookingARes.text();
    expect(bookingAText).not.toContain(secretAddress);
    expect(bookingAText).not.toContain(secretCheckIn);
    const bookingA = (JSON.parse(bookingAText) as BookingRequestResponseDto).booking;
    expect(bookingA.status).toBe("pending");
    expect(bookingA.total_price_cents).toBe(33_500);
    expect(bookingA.cancellation_policy_snapshot).toBe("moderate");

    const hostReqEmail = await waitForMailpitMessage(hostA.email, /booking request/i);
    expect(hostReqEmail.Text).not.toContain(secretAddress);

    const bookingBRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2030-03-11",
        check_out: "2030-03-13",
        guests_count: 2,
        guest_note: "Weekend coastal visit.",
      },
      guestBWebAuth,
    );
    expect(bookingBRes.status).toBe(201);
    const bookingB = ((await bookingBRes.json()) as BookingRequestResponseDto).booking;
    expect(bookingB.status).toBe("pending");

    // Host A raises price and tightens cancellation policy; existing booking snapshots stay immutable (AC-P0-5.5).
    const priceBumpRes = await sendJson(
      app,
      "PATCH",
      `/api/v1/host/listings/${publishedListing.id}`,
      {
        nightly_price_cents: 25_000,
        cancellation_policy: "strict",
      },
      hostAndroidAuth,
    );
    expect(priceBumpRes.status).toBe(200);

    const checkBookingARes = await app.request(`/api/v1/bookings/${bookingA.id}`, {
      headers: guestAWebAuth,
    });
    expect(checkBookingARes.status).toBe(200);
    const checkBookingA = ((await checkBookingARes.json()) as BookingRequestResponseDto).booking;
    expect(checkBookingA.nightly_price_snapshot_cents).toBe(15_000);
    expect(checkBookingA.total_price_cents).toBe(33_500);
    expect(checkBookingA.cancellation_policy_snapshot).toBe("moderate");
    expect("full_address" in checkBookingA).toBe(false);

    // Concurrent confirmations via Promise.all from Android Bearer Host A (AC-P0-5.2).
    const [confirmResA, confirmResB] = await Promise.all([
      sendJson(
        app,
        "POST",
        `/api/v1/host/bookings/${bookingA.id}/confirm`,
        undefined,
        hostAndroidAuth,
      ),
      sendJson(
        app,
        "POST",
        `/api/v1/host/bookings/${bookingB.id}/confirm`,
        undefined,
        hostAndroidAuth,
      ),
    ]);

    const raceStatuses = [confirmResA.status, confirmResB.status].sort((a, b) => a - b);
    expect(raceStatuses).toEqual([200, 409]);

    const aWon = confirmResA.status === 200;
    const winnerRes = aWon ? confirmResA : confirmResB;
    const winnerBookingId = aWon ? bookingA.id : bookingB.id;
    const loserBookingId = aWon ? bookingB.id : bookingA.id;
    const winnerEmail = aWon ? guestA.email : guestB.email;
    const loserEmail = aWon ? guestB.email : guestA.email;
    const winnerIosAuth = aWon ? guestAIosAuth : guestBIosAuth;
    const loserIosAuth = aWon ? guestBIosAuth : guestAIosAuth;

    const winnerConfirmBody = (await winnerRes.json()) as ConfirmHostBookingResponseDto;
    expect(winnerConfirmBody.booking.id).toBe(winnerBookingId);
    expect(winnerConfirmBody.booking.status).toBe("confirmed");

    // Verify PostgreSQL holds strictly 1 confirmed booking on [2030-03-11, 2030-03-13) and the loser was auto-declined.
    const raceRowsInDb = await db
      .select({ id: bookings.id, status: bookings.status })
      .from(bookings)
      .where(
        and(
          eq(bookings.listingId, publishedListing.id),
          eq(bookings.checkIn, "2030-03-11"),
          eq(bookings.checkOut, "2030-03-13"),
        ),
      );
    expect(raceRowsInDb.filter((row) => row.status === "confirmed").map((r) => r.id)).toEqual([
      winnerBookingId,
    ]);
    expect(raceRowsInDb.find((row) => row.id === loserBookingId)?.status).toBe("declined");

    // Mailpit receives confirmation email for winner and declined email for loser.
    await waitForMailpitMessage(winnerEmail, /confirmed/i);
    await waitForMailpitMessage(loserEmail, /declined|not accepted|unavailable/i);

    // Winner opens iOS Bearer session and sees full_address & check_in_instructions unlocked (AC-P0-5.1).
    const winnerBookingDetailRes = await app.request(`/api/v1/bookings/${winnerBookingId}`, {
      headers: winnerIosAuth,
    });
    expect(winnerBookingDetailRes.status).toBe(200);
    const winnerBookingDetail = (
      (await winnerBookingDetailRes.json()) as BookingRequestResponseDto
    ).booking;
    expect(winnerBookingDetail.status).toBe("confirmed");
    expect(winnerBookingDetail.full_address).toBe(secretAddress);
    expect(winnerBookingDetail.check_in_instructions).toBe(secretCheckIn);

    const winnerListingDetailRes = await app.request(`/api/v1/listings/${publishedListing.id}`, {
      headers: winnerIosAuth,
    });
    expect(winnerListingDetailRes.status).toBe(200);
    const winnerListingDetail = (
      (await winnerListingDetailRes.json()) as PublicListingDetailResponseDto
    ).listing;
    expect(winnerListingDetail.full_address).toBe(secretAddress);
    expect(winnerListingDetail.check_in_instructions).toBe(secretCheckIn);

    // Loser STILL cannot see private address or check-in instructions.
    const loserListingDetailRes = await app.request(`/api/v1/listings/${publishedListing.id}`, {
      headers: loserIosAuth,
    });
    expect(loserListingDetailRes.status).toBe(200);
    const loserListingDetailText = await loserListingDetailRes.text();
    expect(loserListingDetailText).not.toContain(secretAddress);
    expect(loserListingDetailText).not.toContain(secretCheckIn);

    // Adjacent half-open check-in on check_out day [2030-03-13, 2030-03-15) succeeds & confirms (AC-P0-5.3).
    const bookingCRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2030-03-13",
        check_out: "2030-03-15",
        guests_count: 2,
      },
      guestCAuth,
    );
    expect(bookingCRes.status).toBe(201);
    const bookingC = ((await bookingCRes.json()) as BookingRequestResponseDto).booking;

    const confirmCRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${bookingC.id}/confirm`,
      undefined,
      hostAndroidAuth,
    );
    expect(confirmCRes.status).toBe(200);

    // Blocking or unblocking a confirmed night [2030-03-11] is rejected with 409 (AC-P0-3.2).
    const blockConfirmedRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/listings/${publishedListing.id}/calendar/blocked-dates`,
      { start_date: "2030-03-11", end_date: "2030-03-11", reason: "Should fail" },
      hostAndroidAuth,
    );
    expect(blockConfirmedRes.status).toBe(409);

    const unblockConfirmedRes = await app.request(
      `/api/v1/host/listings/${publishedListing.id}/calendar/blocked-dates?start_date=2030-03-11&end_date=2030-03-11`,
      { method: "DELETE", headers: hostAndroidAuth },
    );
    expect(unblockConfirmedRes.status).toBe(409);

    // Pending booking expires after 24h when internal maintenance sweeps this listing (AC-P0-5.6).
    const expiringBookingRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: publishedListing.id,
        check_in: "2030-03-25",
        check_out: "2030-03-27",
        guests_count: 2,
      },
      guestBWebAuth,
    );
    expect(expiringBookingRes.status).toBe(201);
    const expiringBooking = ((await expiringBookingRes.json()) as BookingRequestResponseDto)
      .booking;

    const maintenanceRes = await sendJson(app, "POST", "/api/v1/internal/run-maintenance", {
      now: "2030-03-02T12:00:00.000Z",
      listing_id: publishedListing.id,
    });
    expect(maintenanceRes.status).toBe(200);
    const maintenanceBody = (await maintenanceRes.json()) as RunMaintenanceResponseDto;
    expect(maintenanceBody.expired_count).toBe(1);

    const confirmExpiredRes = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${expiringBooking.id}/confirm`,
      undefined,
      hostAndroidAuth,
    );
    expect(confirmExpiredRes.status).toBe(409);

    // Guest B receives unread booking_expired notification and Mailpit email.
    const guestBNotifRes = await app.request("/api/v1/notifications?unread_only=true", {
      headers: guestBIosAuth,
    });
    expect(guestBNotifRes.status).toBe(200);
    const guestBNotifs = (await guestBNotifRes.json()) as NotificationsListResponseDto;
    expect(
      guestBNotifs.notifications.some(
        (n) => n.type === "booking_expired" && n.reference_id === expiringBooking.id,
      ),
    ).toBe(true);
    await waitForMailpitMessage(guestB.email, /expired/i);
  }, 15_000);
});

describe("Suite 3 — Cross-platform P0 Flows 4, 5 & 6 (AC-P0-6.1..8.3, Cookie + Bearer)", () => {
  it("verifies messaging/notifications, cancellation policies/rebooking/completion, favorites & reviews/replies", async () => {
    // Anchor in May 2030 to stay fully isolated from parallel test files.
    let currentNow = new Date("2030-05-01T10:00:00.000Z");
    const app = buildTestApp({ now: () => currentNow });

    const host = await registerAccount(app, "f46-host", "Liam Host");
    const guest1 = await registerAccount(app, "f46-guest1", "Maya Guest");
    const guest2 = await registerAccount(app, "f46-guest2", "Owen Guest");
    const outsider = await registerAccount(app, "f46-outsider", "Riley Outsider");

    const guest1Ios = await loginAccount(app, guest1.email);
    const hostAuth = bearerHeaders(host.token);
    const guest1WebAuth = cookieHeaders(guest1.cookie);
    const guest1IosAuth = bearerHeaders(guest1Ios.token);
    const guest2Auth = bearerHeaders(guest2.token);
    const outsiderAuth = bearerHeaders(outsider.token);

    const flexListing = await createPublishedListing(app, hostAuth, {
      title: `Cedar Porch Villa ${runTag}`,
      city: `Willow-${runTag}`,
      property_type: "villa",
      full_address: `12 Cedar Terrace ${runTag}`,
      check_in_instructions: `Gate code 3310# ${runTag}`,
      nightly_price_cents: 20_000,
      cleaning_fee_cents: 4_000,
      min_nights: 2,
      cancellation_policy: "flexible",
    });

    const moderateListing = await createPublishedListing(app, hostAuth, {
      title: `Moderate Harbor Studio ${runTag}`,
      city: `Willow-${runTag}`,
      property_type: "studio",
      full_address: `34 Moderate Ave ${runTag}`,
      check_in_instructions: `Lockbox 5511# ${runTag}`,
      nightly_price_cents: 10_000,
      cleaning_fee_cents: 2_000,
      min_nights: 1,
      cancellation_policy: "moderate",
    });

    const strictListing = await createPublishedListing(app, hostAuth, {
      title: `Strict Cliff House ${runTag}`,
      city: `Willow-${runTag}`,
      property_type: "house",
      full_address: `56 Cliff Rd ${runTag}`,
      check_in_instructions: `Lockbox 7711# ${runTag}`,
      nightly_price_cents: 30_000,
      cleaning_fee_cents: 5_000,
      min_nights: 2,
      cancellation_policy: "strict",
    });

    // =========================================================================
    // Flow 4 (AC-P0-7.1, AC-P0-7.2): Conversations, messages, notifications & Mailpit
    // =========================================================================
    const openConv1Res = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { listing_id: flexListing.id },
      guest1WebAuth,
    );
    expect([200, 201]).toContain(openConv1Res.status);
    const conv1 = ((await openConv1Res.json()) as ConversationResponseDto).conversation;

    // Opening again for the same (listing_id, guest_id) reuses the single thread.
    const openConv2Res = await sendJson(
      app,
      "POST",
      "/api/v1/conversations",
      { listing_id: flexListing.id },
      guest1IosAuth,
    );
    expect([200, 201]).toContain(openConv2Res.status);
    const conv2 = ((await openConv2Res.json()) as ConversationResponseDto).conversation;
    expect(conv2.id).toBe(conv1.id);

    // Guest 1 (Web Cookie) sends a message; Host gets unread notification + Mailpit email.
    const sendGuestMsgRes = await sendJson(
      app,
      "POST",
      `/api/v1/conversations/${conv1.id}/messages`,
      { body: "Hi! Is early luggage drop-off available at 1 PM?" },
      guest1WebAuth,
    );
    expect(sendGuestMsgRes.status).toBe(201);
    const guestMsgBody = (await sendGuestMsgRes.json()) as SendConversationMessageResponseDto;
    expect(guestMsgBody.message.sender_id).toBe(guest1.userId);

    const hostUnreadBeforeRes = await app.request("/api/v1/notifications/unread-count", {
      headers: hostAuth,
    });
    expect(hostUnreadBeforeRes.status).toBe(200);
    const hostUnreadBefore = (
      (await hostUnreadBeforeRes.json()) as UnreadNotificationCountResponseDto
    ).unread_count;
    expect(hostUnreadBefore).toBeGreaterThanOrEqual(1);

    const hostNotifListRes = await app.request("/api/v1/notifications?unread_only=true", {
      headers: hostAuth,
    });
    expect(hostNotifListRes.status).toBe(200);
    const hostNotifList = (await hostNotifListRes.json()) as NotificationsListResponseDto;
    const msgNotification = hostNotifList.notifications.find(
      (n) => n.type === "new_message" && n.reference_id === conv1.id,
    );
    expect(msgNotification).toBeDefined();

    await waitForMailpitMessage(host.email, /message/i);

    // Host marks the notification as read; unread_count decreases.
    const markReadRes = await sendJson(
      app,
      "POST",
      `/api/v1/notifications/${msgNotification?.id ?? ""}/read`,
      undefined,
      hostAuth,
    );
    expect(markReadRes.status).toBe(200);
    const markReadBody = (await markReadRes.json()) as MarkNotificationReadResponseDto;
    expect(markReadBody.notification.read_at).not.toBeNull();
    expect(markReadBody.unread_count).toBe(hostUnreadBefore - 1);

    // Host (Android Bearer) replies 1 minute later; Guest 1 reads both messages via iOS Bearer.
    currentNow = new Date("2030-05-01T10:01:00.000Z");
    const hostReplyMsgRes = await sendJson(
      app,
      "POST",
      `/api/v1/conversations/${conv1.id}/messages`,
      { body: "Yes, luggage drop-off at 1 PM works great!" },
      hostAuth,
    );
    expect(hostReplyMsgRes.status).toBe(201);

    // Third party is denied access to read or send in the conversation (403).
    const outsiderReadConvRes = await app.request(`/api/v1/conversations/${conv1.id}`, {
      headers: outsiderAuth,
    });
    expect(outsiderReadConvRes.status).toBe(403);

    const outsiderSendMsgRes = await sendJson(
      app,
      "POST",
      `/api/v1/conversations/${conv1.id}/messages`,
      { body: "Intruder message" },
      outsiderAuth,
    );
    expect(outsiderSendMsgRes.status).toBe(403);

    // Switch Guest 1 Guest -> Host -> Guest; thread and messages remain intact.
    await sendJson(app, "PATCH", "/api/v1/profile/mode", { active_mode: "host" }, guest1WebAuth);
    await sendJson(app, "PATCH", "/api/v1/profile/mode", { active_mode: "guest" }, guest1WebAuth);

    const iosConvDetailRes = await app.request(`/api/v1/conversations/${conv1.id}`, {
      headers: guest1IosAuth,
    });
    expect(iosConvDetailRes.status).toBe(200);
    const iosConvDetail = (await iosConvDetailRes.json()) as ConversationDetailResponseDto;
    expect(iosConvDetail.messages).toHaveLength(2);
    expect(iosConvDetail.messages[0]?.body).toContain("early luggage drop-off");
    expect(iosConvDetail.messages[1]?.body).toContain("1 PM works great");

    // =========================================================================
    // Flow 5 (AC-P0-6.1 .. AC-P0-6.4): Cancel pending, 3 policies, release dates, host cancel, complete
    // =========================================================================
    // 5a) Cancelling a pending booking is always free_cancel / 0 (AC-P0-6.1).
    const pendingBookingRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: flexListing.id,
        check_in: "2030-05-10",
        check_out: "2030-05-12",
        guests_count: 2,
      },
      guest1WebAuth,
    );
    expect(pendingBookingRes.status).toBe(201);
    const pendingBooking = ((await pendingBookingRes.json()) as BookingRequestResponseDto).booking;

    const cancelPendingRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${pendingBooking.id}/cancel`,
      { cancel_reason: "Changed travel dates" },
      guest1WebAuth,
    );
    expect(cancelPendingRes.status).toBe(200);
    const cancelledPending = ((await cancelPendingRes.json()) as BookingRequestResponseDto).booking;
    expect(cancelledPending.status).toBe("cancelled_by_guest");
    expect(cancelledPending.cancel_penalty_type).toBe("free_cancel");
    expect(cancelledPending.cancel_penalty_cents).toBe(0);
    const pendingCancelEmail = await waitForMailpitMessage(host.email, /cancelled/i);

    // 5b) Flexible confirmed booking >= 24h before check-in -> preview + free_cancel + immediate date release (AC-P0-6.2, AC-P0-6.3).
    const flexBookingRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: flexListing.id,
        check_in: "2030-05-10",
        check_out: "2030-05-12",
        guests_count: 2,
      },
      guest1WebAuth,
    );
    expect(flexBookingRes.status).toBe(201);
    const flexBooking = ((await flexBookingRes.json()) as BookingRequestResponseDto).booking;

    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/host/bookings/${flexBooking.id}/confirm`,
          undefined,
          hostAuth,
        )
      ).status,
    ).toBe(200);

    const flexPreviewRes = await app.request(
      `/api/v1/bookings/${flexBooking.id}/cancel-preview`,
      { headers: guest1IosAuth },
    );
    expect(flexPreviewRes.status).toBe(200);
    const flexPreview = ((await flexPreviewRes.json()) as CancelBookingPreviewResponseDto).preview;
    expect(flexPreview.cancellation_policy).toBe("flexible");
    expect(flexPreview.cancel_penalty_type).toBe("free_cancel");
    expect(flexPreview.cancel_penalty_cents).toBe(0);

    const flexCancelRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${flexBooking.id}/cancel`,
      { cancel_reason: "Flight rescheduled" },
      guest1WebAuth,
    );
    expect(flexCancelRes.status).toBe(200);
    const flexCancelled = ((await flexCancelRes.json()) as BookingRequestResponseDto).booking;
    expect(flexCancelled.status).toBe("cancelled_by_guest");
    expect(flexCancelled.cancel_penalty_type).toBe("free_cancel");
    expect(flexCancelled.cancel_penalty_cents).toBe(0);

    // Exclude the earlier pending cancellation email so we verify this confirmed cancellation also triggered an email.
    await waitForMailpitMessage(host.email, /cancelled/i, {
      excludeIds: new Set([pendingCancelEmail.ID]),
    });

    // Moderate (< 5 days -> 50% total) & Strict (< 14 days -> 100% total) late_cancel previews (AC-P0-6.2).
    const modBookingRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: moderateListing.id,
        check_in: "2030-05-03",
        check_out: "2030-05-05",
        guests_count: 1,
      },
      guest1WebAuth,
    );
    expect(modBookingRes.status).toBe(201);
    const modBooking = ((await modBookingRes.json()) as BookingRequestResponseDto).booking;
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/host/bookings/${modBooking.id}/confirm`,
          undefined,
          hostAuth,
        )
      ).status,
    ).toBe(200);
    const modPreviewRes = await app.request(
      `/api/v1/bookings/${modBooking.id}/cancel-preview`,
      { headers: guest1WebAuth },
    );
    expect(modPreviewRes.status).toBe(200);
    const modPreview = ((await modPreviewRes.json()) as CancelBookingPreviewResponseDto).preview;
    expect(modPreview.cancel_penalty_type).toBe("late_cancel");
    expect(modPreview.cancel_penalty_cents).toBe(Math.round(modBooking.total_price_cents * 0.5));

    const strictBookingRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: strictListing.id,
        check_in: "2030-05-10",
        check_out: "2030-05-12",
        guests_count: 2,
      },
      guest1WebAuth,
    );
    expect(strictBookingRes.status).toBe(201);
    const strictBooking = ((await strictBookingRes.json()) as BookingRequestResponseDto).booking;
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/host/bookings/${strictBooking.id}/confirm`,
          undefined,
          hostAuth,
        )
      ).status,
    ).toBe(200);
    const strictPreviewRes = await app.request(
      `/api/v1/bookings/${strictBooking.id}/cancel-preview`,
      { headers: guest1WebAuth },
    );
    expect(strictPreviewRes.status).toBe(200);
    const strictPreview = (
      (await strictPreviewRes.json()) as CancelBookingPreviewResponseDto
    ).preview;
    expect(strictPreview.cancel_penalty_type).toBe("late_cancel");
    expect(strictPreview.cancel_penalty_cents).toBe(strictBooking.total_price_cents);

    // 5c) Dates [2030-05-10, 2030-05-12) on flexListing are immediately re-bookable by Guest 2 (AC-P0-6.3).
    const guest2RebookRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: flexListing.id,
        check_in: "2030-05-10",
        check_out: "2030-05-12",
        guests_count: 2,
      },
      guest2Auth,
    );
    expect(guest2RebookRes.status).toBe(201);
    const guest2Booking = ((await guest2RebookRes.json()) as BookingRequestResponseDto).booking;

    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/host/bookings/${guest2Booking.id}/confirm`,
          undefined,
          hostAuth,
        )
      ).status,
    ).toBe(200);

    // Host cancel requires a non-empty cancel_reason (400 when missing, 200 with reason -> frees dates).
    const hostCancelMissingReason = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${guest2Booking.id}/cancel`,
      { cancel_reason: "   " },
      hostAuth,
    );
    expect(hostCancelMissingReason.status).toBe(400);

    const hostCancelOk = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${guest2Booking.id}/cancel`,
      { cancel_reason: "Emergency water heater replacement" },
      hostAuth,
    );
    expect(hostCancelOk.status).toBe(200);
    const hostCancelledBooking = ((await hostCancelOk.json()) as HostBookingResponseDto).booking;
    expect(hostCancelledBooking.status).toBe("cancelled_by_host");
    expect(hostCancelledBooking.cancel_reason).toBe("Emergency water heater replacement");
    await waitForMailpitMessage(guest2.email, /cancelled/i);

    // 5d) Guest 1 books freed [2030-05-10, 2030-05-12), confirms, then maintenance completes it (AC-P0-6.4).
    const stayBookingRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: flexListing.id,
        check_in: "2030-05-10",
        check_out: "2030-05-12",
        guests_count: 2,
      },
      guest1WebAuth,
    );
    expect(stayBookingRes.status).toBe(201);
    const stayBooking = ((await stayBookingRes.json()) as BookingRequestResponseDto).booking;

    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/host/bookings/${stayBooking.id}/confirm`,
          undefined,
          hostAuth,
        )
      ).status,
    ).toBe(200);

    // Review before completion must be rejected with 409 (AC-P0-8.2).
    const prematureReviewRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${stayBooking.id}/review`,
      {
        rating: 5,
        comment: "Trying to review before the stay has completed.",
      },
      guest1WebAuth,
    );
    expect(prematureReviewRes.status).toBe(409);

    // Create declined & expired bookings on flexListing to confirm they cannot be cancelled (AC-P0-6.4).
    const toDeclineRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: flexListing.id,
        check_in: "2030-05-15",
        check_out: "2030-05-17",
        guests_count: 2,
      },
      guest2Auth,
    );
    expect(toDeclineRes.status).toBe(201);
    const toDeclineBooking = ((await toDeclineRes.json()) as BookingRequestResponseDto).booking;
    expect(
      (
        await sendJson(
          app,
          "POST",
          `/api/v1/host/bookings/${toDeclineBooking.id}/decline`,
          { host_decline_reason: "Dates reserved for family" },
          hostAuth,
        )
      ).status,
    ).toBe(200);

    const toExpireRes = await sendJson(
      app,
      "POST",
      "/api/v1/bookings",
      {
        listing_id: flexListing.id,
        check_in: "2030-05-20",
        check_out: "2030-05-22",
        guests_count: 2,
      },
      guest2Auth,
    );
    expect(toExpireRes.status).toBe(201);
    const toExpireBooking = ((await toExpireRes.json()) as BookingRequestResponseDto).booking;

    // Run maintenance after check_out (2030-05-13) on flexListing: expires pending & completes confirmed.
    const completeMaintRes = await sendJson(app, "POST", "/api/v1/internal/run-maintenance", {
      now: "2030-05-13T08:00:00.000Z",
      listing_id: flexListing.id,
    });
    expect(completeMaintRes.status).toBe(200);
    const completeMaintBody = (await completeMaintRes.json()) as RunMaintenanceResponseDto;
    expect(completeMaintBody.completed_count).toBe(1);
    expect(completeMaintBody.expired_count).toBe(1);

    const completedDetailRes = await app.request(`/api/v1/bookings/${stayBooking.id}`, {
      headers: guest1IosAuth,
    });
    expect(completedDetailRes.status).toBe(200);
    const completedDetail = ((await completedDetailRes.json()) as BookingRequestResponseDto)
      .booking;
    expect(completedDetail.status).toBe("completed");
    expect(completedDetail.full_address).toBe(`12 Cedar Terrace ${runTag}`);
    expect(completedDetail.check_in_instructions).toBe(`Gate code 3310# ${runTag}`);

    const guest1CompletedNotifsRes = await app.request("/api/v1/notifications?unread_only=true", {
      headers: guest1IosAuth,
    });
    expect(guest1CompletedNotifsRes.status).toBe(200);
    const guest1CompletedNotifs = (await guest1CompletedNotifsRes.json()) as NotificationsListResponseDto;
    expect(
      guest1CompletedNotifs.notifications.some(
        (n) => n.type === "booking_completed" && n.reference_id === stayBooking.id,
      ),
    ).toBe(true);

    await waitForMailpitMessage(guest1.email, /completed|review/i);

    // Cancelling completed, declined, or expired bookings is rejected with 409 (AC-P0-6.4).
    const cancelCompletedGuest = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${stayBooking.id}/cancel`,
      { cancel_reason: "Too late" },
      guest1WebAuth,
    );
    expect(cancelCompletedGuest.status).toBe(409);

    const cancelCompletedHost = await sendJson(
      app,
      "POST",
      `/api/v1/host/bookings/${stayBooking.id}/cancel`,
      { cancel_reason: "Too late" },
      hostAuth,
    );
    expect(cancelCompletedHost.status).toBe(409);

    const cancelDeclinedRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${toDeclineBooking.id}/cancel`,
      {},
      guest2Auth,
    );
    expect(cancelDeclinedRes.status).toBe(409);

    const cancelExpiredRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${toExpireBooking.id}/cancel`,
      {},
      guest2Auth,
    );
    expect(cancelExpiredRes.status).toBe(409);

    // =========================================================================
    // Flow 6 (AC-P0-8.1 .. AC-P0-8.3): Favorites sync + idempotency, reviews & host reply
    // =========================================================================
    // 6a) Favorites: add, duplicate add (idempotent), cross-platform read (Cookie -> Bearer), remove (AC-P0-8.1).
    const favAdd1Res = await sendJson(
      app,
      "PUT",
      `/api/v1/favorites/${flexListing.id}`,
      undefined,
      guest1WebAuth,
    );
    expect(favAdd1Res.status).toBe(200);
    expect(((await favAdd1Res.json()) as AddFavoriteResponseDto).is_favorited).toBe(true);

    const favAdd2Res = await sendJson(
      app,
      "PUT",
      `/api/v1/favorites/${flexListing.id}`,
      undefined,
      guest1WebAuth,
    );
    expect(favAdd2Res.status).toBe(200);

    const iosFavListRes = await app.request("/api/v1/favorites", { headers: guest1IosAuth });
    expect(iosFavListRes.status).toBe(200);
    const iosFavList = (await iosFavListRes.json()) as FavoritesListResponseDto;
    expect(iosFavList.favorites.map((item) => item.listing.id)).toEqual([flexListing.id]);

    // Verify guest trips still intact after earlier Guest <-> Host switches (AC-P0-1.4).
    const guest1TripsRes = await app.request("/api/v1/bookings/trips", {
      headers: guest1IosAuth,
    });
    expect(guest1TripsRes.status).toBe(200);
    const guest1Trips = (await guest1TripsRes.json()) as GuestTripsResponseDto;
    expect(guest1Trips.trips.some((t) => t.id === stayBooking.id && t.status === "completed")).toBe(
      true,
    );

    const favRemoveRes = await app.request(`/api/v1/favorites/${flexListing.id}`, {
      method: "DELETE",
      headers: guest1IosAuth,
    });
    expect(favRemoveRes.status).toBe(200);
    expect(((await favRemoveRes.json()) as RemoveFavoriteResponseDto).is_favorited).toBe(false);

    const webFavAfterRemoveRes = await app.request("/api/v1/favorites", {
      headers: guest1WebAuth,
    });
    expect(webFavAfterRemoveRes.status).toBe(200);
    const webFavAfterRemove = (await webFavAfterRemoveRes.json()) as FavoritesListResponseDto;
    expect(webFavAfterRemove.favorites).toHaveLength(0);

    // 6b) Reviews: outsider 403, invalid payload 400, valid 5-star 201, duplicate 409, rating update & reply (AC-P0-8.2, AC-P0-8.3).
    const outsiderReviewRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${stayBooking.id}/review`,
      {
        rating: 5,
        comment: "Outsider attempting to review another guest's stay.",
      },
      outsiderAuth,
    );
    expect(outsiderReviewRes.status).toBe(403);

    const badReviewRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${stayBooking.id}/review`,
      {
        rating: 6,
        comment: "Too short",
      },
      guest1WebAuth,
    );
    expect(badReviewRes.status).toBe(400);

    const createReviewRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${stayBooking.id}/review`,
      {
        rating: 5,
        comment: "Spotless villa, effortless check-in, and warm host communication throughout.",
      },
      guest1WebAuth,
    );
    expect(createReviewRes.status).toBe(201);
    const createdReviewBody = (await createReviewRes.json()) as CreateBookingReviewResponseDto;
    expect(createdReviewBody.review.rating).toBe(5);
    expect(createdReviewBody.listing_rating.avg_rating).toBe(5);
    expect(createdReviewBody.listing_rating.review_count).toBe(1);

    // Duplicate review for the same booking is rejected with 409.
    const dupReviewRes = await sendJson(
      app,
      "POST",
      `/api/v1/bookings/${stayBooking.id}/review`,
      {
        rating: 4,
        comment: "Attempting to submit a duplicate review for the same stay.",
      },
      guest1IosAuth,
    );
    expect(dupReviewRes.status).toBe(409);

    // Host receives unread new_review notification + Mailpit email (AC-P0-7.2).
    const hostReviewNotifsRes = await app.request("/api/v1/notifications?unread_only=true", {
      headers: hostAuth,
    });
    expect(hostReviewNotifsRes.status).toBe(200);
    const hostReviewNotifs = (await hostReviewNotifsRes.json()) as NotificationsListResponseDto;
    expect(
      hostReviewNotifs.notifications.some(
        (n) =>
          n.type === "new_review" &&
          n.reference_type === "listing" &&
          n.reference_id === flexListing.id,
      ),
    ).toBe(true);
    await waitForMailpitMessage(host.email, /review/i);

    // Non-owner cannot post host_reply (403); owner posts host_reply (200) and public detail reflects it.
    const outsiderReplyRes = await sendJson(
      app,
      "POST",
      `/api/v1/reviews/${createdReviewBody.review.id}/reply`,
      { host_reply: "Unauthorized reply attempt" },
      outsiderAuth,
    );
    expect(outsiderReplyRes.status).toBe(403);

    const guestReplyRes = await sendJson(
      app,
      "POST",
      `/api/v1/reviews/${createdReviewBody.review.id}/reply`,
      { host_reply: "Guest cannot reply as host" },
      guest1WebAuth,
    );
    expect(guestReplyRes.status).toBe(403);

    const hostReplyRes = await sendJson(
      app,
      "POST",
      `/api/v1/reviews/${createdReviewBody.review.id}/reply`,
      { host_reply: "Thank you Maya! You are welcome back anytime." },
      hostAuth,
    );
    expect(hostReplyRes.status).toBe(200);
    const hostReplyBody = (await hostReplyRes.json()) as ReplyToReviewResponseDto;
    expect(hostReplyBody.review.host_reply).toBe("Thank you Maya! You are welcome back anytime.");
    expect(hostReplyBody.review.host_replied_at).not.toBeNull();

    const hostReviewsRes = await app.request(
      `/api/v1/host/reviews?listing_id=${flexListing.id}`,
      { headers: hostAuth },
    );
    expect(hostReviewsRes.status).toBe(200);
    const hostReviewsBody = (await hostReviewsRes.json()) as HostReviewsResponseDto;
    expect(hostReviewsBody.reviews).toHaveLength(1);
    expect(hostReviewsBody.reviews[0]?.host_reply).toBe(
      "Thank you Maya! You are welcome back anytime.",
    );

    const finalListingRes = await app.request(`/api/v1/listings/${flexListing.id}`);
    expect(finalListingRes.status).toBe(200);
    const finalListingBody = (await finalListingRes.json()) as PublicListingDetailResponseDto;
    expect(finalListingBody.listing.avg_rating).toBe(5);
    expect(finalListingBody.listing.review_count).toBe(1);
    expect(finalListingBody.reviews).toHaveLength(1);
    expect(finalListingBody.reviews[0]?.host_reply).toBe(
      "Thank you Maya! You are welcome back anytime.",
    );
  }, 15_000);
});
