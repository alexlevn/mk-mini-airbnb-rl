import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  AppError,
  MAX_AVATAR_BYTES,
  SESSION_COOKIE_NAME,
  parseConfig,
} from "@mini-airbnb/core";
import { createDbPool, pingDatabase, users } from "@mini-airbnb/db";
import { createApp } from "../src/app.js";
import type { AuthUser } from "../src/middleware/auth-guard.js";
import { FORBIDDEN_MESSAGE, assertResourceOwner } from "../src/middleware/ownership-guard.js";

interface OpenApiSchemaObject {
  readonly required?: readonly string[];
  readonly properties?: Record<string, unknown>;
}

interface OpenApiDoc {
  readonly paths: Record<string, Record<string, unknown>>;
  readonly components: {
    readonly schemas: {
      readonly AuthUser: OpenApiSchemaObject;
      readonly ProfileResponse: OpenApiSchemaObject;
      readonly UpdateProfileRequest: OpenApiSchemaObject;
      readonly UpdateModeRequest: OpenApiSchemaObject;
      readonly AvatarUploadRequest: OpenApiSchemaObject;
      readonly ValidationIssue: OpenApiSchemaObject;
      readonly ErrorResponse: OpenApiSchemaObject;
      readonly ErrorDetail: OpenApiSchemaObject;
    };
  };
}

interface ProfileResponseBody {
  readonly user: AuthUser;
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
const tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "mini-airbnb-profile-test-"));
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

async function patchJson(
  app: ReturnType<typeof createApp>,
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return app.request(url, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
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

describe("assertResourceOwner (ownership-guard unit tests)", () => {
  const sampleUser: AuthUser = {
    id: "11111111-1111-4111-8111-111111111111",
    email: "owner@example.com",
    full_name: "Owner User",
    phone: null,
    avatar_url: null,
    bio: null,
    active_mode: "host",
    role: "user",
    created_at: "2026-12-30T00:00:00.000Z",
  };

  it("throws 401 UNAUTHORIZED when authUser is null", () => {
    try {
      assertResourceOwner(null, sampleUser.id);
      expect.unreachable("Expected assertResourceOwner to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      const appErr = err as AppError;
      expect(appErr.statusCode).toBe(401);
      expect(appErr.code).toBe("UNAUTHORIZED");
    }
  });

  it("throws 403 FORBIDDEN when ownerUserId differs even in host mode", () => {
    const otherId = "22222222-2222-4222-8222-222222222222";
    try {
      assertResourceOwner(sampleUser, otherId);
      expect.unreachable("Expected assertResourceOwner to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      const appErr = err as AppError;
      expect(appErr.statusCode).toBe(403);
      expect(appErr.code).toBe("FORBIDDEN");
      expect(appErr.message).toBe(FORBIDDEN_MESSAGE);
      expect(appErr.details).toEqual({});
    }
  });

  it("passes when authUser.id matches ownerUserId", () => {
    expect(() => assertResourceOwner(sampleUser, sampleUser.id)).not.toThrow();
    expect(() =>
      assertResourceOwner({ ...sampleUser, active_mode: "guest" }, sampleUser.id),
    ).not.toThrow();
  });
});

describe("Profile, avatar upload, mode switching & ownership guard integration tests", () => {
  it("GET /api/v1/profile requires auth and supports both cookie and Bearer sessions", async () => {
    const app = buildTestApp();

    const unauthRes = await app.request("/api/v1/profile");
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get("cache-control")).toBe("no-store");
    const unauthBody = (await unauthRes.json()) as ErrorResponseBody;
    expect(unauthBody.error.code).toBe("UNAUTHORIZED");

    const account = await registerTestUser(app, "get-profile", "Profile Reader");

    const cookieRes = await app.request("/api/v1/profile", {
      headers: { Cookie: account.cookie },
    });
    expect(cookieRes.status).toBe(200);
    expect(cookieRes.headers.get("cache-control")).toBe("no-store");
    const cookieBody = (await cookieRes.json()) as ProfileResponseBody;
    expect(cookieBody.user.id).toBe(account.user.id);
    expect(cookieBody.user.full_name).toBe("Profile Reader");
    expect("password_hash" in cookieBody.user).toBe(false);

    const bearerRes = await app.request("/api/v1/profile", {
      headers: { Authorization: `Bearer ${account.token}` },
    });
    expect(bearerRes.status).toBe(200);
    expect(bearerRes.headers.get("cache-control")).toBe("no-store");
    const bearerBody = (await bearerRes.json()) as ProfileResponseBody;
    expect(bearerBody.user).toEqual(cookieBody.user);
  });

  it("PATCH /api/v1/profile persists edits, normalizes blank phone/bio to null, validates, and ignores mass assignment", async () => {
    const app = buildTestApp();
    const account = await registerTestUser(app, "patch-profile", "Initial Name");

    const updateRes = await patchJson(
      app,
      "/api/v1/profile",
      {
        full_name: "  Alex Host  ",
        phone: "  +1 415 555 0199  ",
        bio: "  Coastal cottage enthusiast.  ",
        role: "admin",
        active_mode: "host",
        email: "attacker@example.com",
        avatar_url: "/uploads/avatars/forged.png",
      },
      { Authorization: `Bearer ${account.token}` },
    );
    expect(updateRes.status).toBe(200);
    expect(updateRes.headers.get("cache-control")).toBe("no-store");
    const updatedBody = (await updateRes.json()) as ProfileResponseBody;
    expect(updatedBody.user.full_name).toBe("Alex Host");
    expect(updatedBody.user.phone).toBe("+1 415 555 0199");
    expect(updatedBody.user.bio).toBe("Coastal cottage enthusiast.");
    expect(updatedBody.user.role).toBe("user");
    expect(updatedBody.user.active_mode).toBe("guest");
    expect(updatedBody.user.email).toBe(account.user.email);
    expect(updatedBody.user.avatar_url).toBeNull();

    // Verify persistence via both GET /api/v1/profile and GET /api/v1/auth/me.
    const profileRes = await app.request("/api/v1/profile", {
      headers: { Cookie: account.cookie },
    });
    expect(profileRes.status).toBe(200);
    expect((await profileRes.json()) as ProfileResponseBody).toEqual(updatedBody);

    const meRes = await app.request("/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${account.token}` },
    });
    expect(meRes.status).toBe(200);
    expect((await meRes.json()) as ProfileResponseBody).toEqual(updatedBody);

    // Partial update of bio only must preserve full_name and phone.
    const partialRes = await patchJson(
      app,
      "/api/v1/profile",
      { bio: "Updated bio only." },
      { Cookie: account.cookie },
    );
    expect(partialRes.status).toBe(200);
    const partialBody = (await partialRes.json()) as ProfileResponseBody;
    expect(partialBody.user.full_name).toBe("Alex Host");
    expect(partialBody.user.phone).toBe("+1 415 555 0199");
    expect(partialBody.user.bio).toBe("Updated bio only.");

    // Blank strings normalize phone and bio to null.
    const clearRes = await patchJson(
      app,
      "/api/v1/profile",
      { phone: "", bio: "   " },
      { Authorization: `Bearer ${account.token}` },
    );
    expect(clearRes.status).toBe(200);
    const clearBody = (await clearRes.json()) as ProfileResponseBody;
    expect(clearBody.user.full_name).toBe("Alex Host");
    expect(clearBody.user.phone).toBeNull();
    expect(clearBody.user.bio).toBeNull();

    // Reject empty object, oversized fields, and malformed JSON with 400 VALIDATION_ERROR.
    const emptyRes = await patchJson(
      app,
      "/api/v1/profile",
      {},
      { Authorization: `Bearer ${account.token}` },
    );
    expect(emptyRes.status).toBe(400);
    const emptyBody = (await emptyRes.json()) as ErrorResponseBody;
    expect(emptyBody.error.code).toBe("VALIDATION_ERROR");

    const tooLongRes = await patchJson(
      app,
      "/api/v1/profile",
      { full_name: "A".repeat(101), phone: "1".repeat(31), bio: "B".repeat(501) },
      { Authorization: `Bearer ${account.token}` },
    );
    expect(tooLongRes.status).toBe(400);
    const tooLongBody = (await tooLongRes.json()) as ErrorResponseBody;
    expect(tooLongBody.error.code).toBe("VALIDATION_ERROR");
    expect(Array.isArray(tooLongBody.error.details.issues)).toBe(true);

    const badJsonRes = await patchJson(
      app,
      "/api/v1/profile",
      "{bad json",
      { Authorization: `Bearer ${account.token}` },
    );
    expect(badJsonRes.status).toBe(400);
    expect(((await badJsonRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    // Wrong field types (null full_name, numeric phone, array bio) return 400, never 500.
    const wrongTypesRes = await patchJson(
      app,
      "/api/v1/profile",
      { full_name: null, phone: 12345, bio: ["invalid"] },
      { Authorization: `Bearer ${account.token}` },
    );
    expect(wrongTypesRes.status).toBe(400);
    expect(((await wrongTypesRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");
  });

  it("POST /api/v1/profile/avatar uploads PNG/JPEG/WebP, serves via GET /uploads/*, replaces old file, and rejects invalid/oversized/traversal requests", async () => {
    const app = buildTestApp();
    const account = await registerTestUser(app, "avatar-upload", "Avatar Owner");

    // 1. Unauthenticated upload rejected with 401.
    const unauthForm = new FormData();
    unauthForm.append("avatar", new File([VALID_PNG_BYTES], "avatar.png", { type: "image/png" }));
    const unauthRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      body: unauthForm,
    });
    expect(unauthRes.status).toBe(401);

    // 2. Upload PNG, verify stored relative URL & served bytes/headers.
    const pngForm = new FormData();
    pngForm.append("avatar", new File([VALID_PNG_BYTES], "photo.png", { type: "image/png" }));
    const pngRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: { Authorization: `Bearer ${account.token}` },
      body: pngForm,
    });
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get("cache-control")).toBe("no-store");
    const pngBody = (await pngRes.json()) as ProfileResponseBody;
    const pngUrl = pngBody.user.avatar_url;
    expect(pngUrl).toMatch(/^\/uploads\/avatars\/[0-9a-f-]+\.png$/);

    const servePngRes = await app.request(pngUrl ?? "");
    expect(servePngRes.status).toBe(200);
    expect(servePngRes.headers.get("content-type")).toBe("image/png");
    expect(servePngRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(servePngRes.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(new Uint8Array(await servePngRes.arrayBuffer())).toEqual(VALID_PNG_BYTES);

    const oldPngDiskPath = path.join(tempUploadsDir, (pngUrl ?? "").replace(/^\/uploads\//, ""));
    expect(fs.existsSync(oldPngDiskPath)).toBe(true);

    // 3. Upload JPEG — replaces avatar and cleans up previous PNG file on disk.
    const jpegForm = new FormData();
    jpegForm.append("avatar", new File([VALID_JPEG_BYTES], "photo.jpg", { type: "image/jpeg" }));
    const jpegRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: { Cookie: account.cookie },
      body: jpegForm,
    });
    expect(jpegRes.status).toBe(200);
    const jpegBody = (await jpegRes.json()) as ProfileResponseBody;
    const jpegUrl = jpegBody.user.avatar_url;
    expect(jpegUrl).toMatch(/^\/uploads\/avatars\/[0-9a-f-]+\.jpg$/);
    expect(jpegUrl).not.toBe(pngUrl);
    expect(fs.existsSync(oldPngDiskPath)).toBe(false);

    const oldServeRes = await app.request(pngUrl ?? "");
    expect(oldServeRes.status).toBe(404);

    const serveJpegRes = await app.request(jpegUrl ?? "");
    expect(serveJpegRes.status).toBe(200);
    expect(serveJpegRes.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await serveJpegRes.arrayBuffer())).toEqual(VALID_JPEG_BYTES);

    // 4. Upload WebP — verifies third supported format and cleans up JPEG.
    const webpForm = new FormData();
    webpForm.append("avatar", new File([VALID_WEBP_BYTES], "photo.webp", { type: "image/webp" }));
    const webpRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: { Authorization: `Bearer ${account.token}` },
      body: webpForm,
    });
    expect(webpRes.status).toBe(200);
    const webpBody = (await webpRes.json()) as ProfileResponseBody;
    const webpUrl = webpBody.user.avatar_url;
    expect(webpUrl).toMatch(/^\/uploads\/avatars\/[0-9a-f-]+\.webp$/);

    const serveWebpRes = await app.request(webpUrl ?? "");
    expect(serveWebpRes.status).toBe(200);
    expect(serveWebpRes.headers.get("content-type")).toBe("image/webp");
    expect(serveWebpRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await serveWebpRes.arrayBuffer())).toEqual(VALID_WEBP_BYTES);

    // 5. Missing file / wrong Content-Type → 400 MISSING_FILE.
    const missingFieldForm = new FormData();
    missingFieldForm.append("other", "not-a-file");
    const missingFieldRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: { Authorization: `Bearer ${account.token}` },
      body: missingFieldForm,
    });
    expect(missingFieldRes.status).toBe(400);
    expect(((await missingFieldRes.json()) as ErrorResponseBody).error.code).toBe("MISSING_FILE");

    const wrongCtRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${account.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ avatar: "fake" }),
    });
    expect(wrongCtRes.status).toBe(400);
    expect(((await wrongCtRes.json()) as ErrorResponseBody).error.code).toBe("MISSING_FILE");

    // 6. Forged SVG / text claiming image/png → 400 INVALID_FILE_TYPE.
    const forgedSvg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
    const forgedForm = new FormData();
    forgedForm.append("avatar", new File([forgedSvg], "evil.png", { type: "image/png" }));
    const forgedRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: { Authorization: `Bearer ${account.token}` },
      body: forgedForm,
    });
    expect(forgedRes.status).toBe(400);
    expect(((await forgedRes.json()) as ErrorResponseBody).error.code).toBe("INVALID_FILE_TYPE");

    // 7. Oversized file (> 5 MB) → 400 FILE_TOO_LARGE (both via Content-Length and actual file size).
    const earlyLargeRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${account.token}`,
        "Content-Type": "multipart/form-data; boundary=---test",
        "Content-Length": String(MAX_AVATAR_BYTES + 300_000),
      },
      body: "placeholder",
    });
    expect(earlyLargeRes.status).toBe(400);
    expect(((await earlyLargeRes.json()) as ErrorResponseBody).error.code).toBe("FILE_TOO_LARGE");

    const oversizedBytes = new Uint8Array(MAX_AVATAR_BYTES + 1);
    oversizedBytes.set(VALID_PNG_BYTES, 0);
    const oversizedForm = new FormData();
    oversizedForm.append("avatar", new File([oversizedBytes], "huge.png", { type: "image/png" }));
    const oversizedRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: { Authorization: `Bearer ${account.token}` },
      body: oversizedForm,
    });
    expect(oversizedRes.status).toBe(400);
    expect(((await oversizedRes.json()) as ErrorResponseBody).error.code).toBe("FILE_TOO_LARGE");

    // Oversized streamed body without Content-Length exceeding multipart cap → 400 FILE_TOO_LARGE.
    const hugeStreamBytes = new Uint8Array(MAX_AVATAR_BYTES + 300_000);
    const hugeStreamForm = new FormData();
    hugeStreamForm.append(
      "avatar",
      new File([hugeStreamBytes], "streamed-huge.png", { type: "image/png" }),
    );
    const hugeStreamRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: { Authorization: `Bearer ${account.token}` },
      body: hugeStreamForm,
    });
    expect(hugeStreamRes.status).toBe(400);
    expect(((await hugeStreamRes.json()) as ErrorResponseBody).error.code).toBe("FILE_TOO_LARGE");

    // 8. Traversal, hidden files, missing files, and symlinks under /uploads/* → 404 NOT_FOUND.
    const symlinkTarget = path.join(os.tmpdir(), `outside-${randomUUID()}.png`);
    const symlinkPath = path.join(tempUploadsDir, "avatars", "linked.png");
    fs.writeFileSync(symlinkTarget, VALID_PNG_BYTES);
    fs.symlinkSync(symlinkTarget, symlinkPath);
    try {
      for (const badPath of [
        "/uploads/../package.json",
        "/uploads/%2e%2e/package.json",
        "/uploads/avatars/%2e%2e/%2e%2e/package.json",
        "/uploads/avatars/.hidden.png",
        "/uploads/avatars/does-not-exist.png",
        "/uploads/avatars/linked.png",
      ]) {
        const res = await app.request(badPath);
        expect(res.status).toBe(404);
        expect(((await res.json()) as ErrorResponseBody).error.code).toBe("NOT_FOUND");
      }
    } finally {
      fs.rmSync(symlinkPath, { force: true });
      fs.rmSync(symlinkTarget, { force: true });
    }
  });

  it("PATCH /api/v1/profile/mode switches guest <-> host without altering profile data or sessions", async () => {
    const app = buildTestApp();
    const account = await registerTestUser(app, "mode-switch", "Mode Switcher");

    // Populate profile fields and avatar before switching modes.
    await patchJson(
      app,
      "/api/v1/profile",
      { full_name: "Mode Switcher Pro", phone: "+1 555 0100", bio: "Loves hosting." },
      { Authorization: `Bearer ${account.token}` },
    );
    const avatarForm = new FormData();
    avatarForm.append("avatar", new File([VALID_PNG_BYTES], "avatar.png", { type: "image/png" }));
    const avatarRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: { Authorization: `Bearer ${account.token}` },
      body: avatarForm,
    });
    const beforeUser = ((await avatarRes.json()) as ProfileResponseBody).user;
    expect(beforeUser.active_mode).toBe("guest");

    // Reject invalid mode.
    const badModeRes = await patchJson(
      app,
      "/api/v1/profile/mode",
      { active_mode: "admin" },
      { Authorization: `Bearer ${account.token}` },
    );
    expect(badModeRes.status).toBe(400);
    expect(((await badModeRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    // Switch guest -> host via cookie session.
    const toHostRes = await patchJson(
      app,
      "/api/v1/profile/mode",
      { active_mode: "host" },
      { Cookie: account.cookie },
    );
    expect(toHostRes.status).toBe(200);
    expect(toHostRes.headers.get("cache-control")).toBe("no-store");
    const hostUser = ((await toHostRes.json()) as ProfileResponseBody).user;
    expect(hostUser.active_mode).toBe("host");
    expect(hostUser.full_name).toBe(beforeUser.full_name);
    expect(hostUser.phone).toBe(beforeUser.phone);
    expect(hostUser.bio).toBe(beforeUser.bio);
    expect(hostUser.avatar_url).toBe(beforeUser.avatar_url);

    // Bearer session still works and sees host mode.
    const meHostRes = await app.request("/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${account.token}` },
    });
    expect(meHostRes.status).toBe(200);
    expect(((await meHostRes.json()) as ProfileResponseBody).user.active_mode).toBe("host");

    // Switch host -> guest via Bearer session.
    const toGuestRes = await patchJson(
      app,
      "/api/v1/profile/mode",
      { active_mode: "guest" },
      { Authorization: `Bearer ${account.token}` },
    );
    expect(toGuestRes.status).toBe(200);
    const guestUser = ((await toGuestRes.json()) as ProfileResponseBody).user;
    expect(guestUser.active_mode).toBe("guest");
    expect(guestUser.full_name).toBe(beforeUser.full_name);
    expect(guestUser.phone).toBe(beforeUser.phone);
    expect(guestUser.bio).toBe(beforeUser.bio);
    expect(guestUser.avatar_url).toBe(beforeUser.avatar_url);

    // Cookie session still works and sees guest mode.
    const profileGuestRes = await app.request("/api/v1/profile", {
      headers: { Cookie: account.cookie },
    });
    expect(profileGuestRes.status).toBe(200);
    expect(((await profileGuestRes.json()) as ProfileResponseBody).user.active_mode).toBe("guest");
  });

  it("AC-P0-1.4: PATCH /api/v1/users/:userId/profile returns 403 FORBIDDEN for another user even in host mode and allows self updates", async () => {
    const app = buildTestApp();
    const userA = await registerTestUser(app, "owner-a", "User Alpha");
    const userB = await registerTestUser(app, "owner-b", "User Beta");

    // Unauthenticated request returns 401.
    const unauthRes = await patchJson(app, `/api/v1/users/${userB.user.id}/profile`, {
      full_name: "Intruder",
    });
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get("cache-control")).toBe("no-store");

    // Invalid UUID returns 400 VALIDATION_ERROR.
    const invalidIdRes = await patchJson(
      app,
      "/api/v1/users/not-a-uuid/profile",
      { full_name: "Nope" },
      { Authorization: `Bearer ${userA.token}` },
    );
    expect(invalidIdRes.status).toBe(400);
    expect(((await invalidIdRes.json()) as ErrorResponseBody).error.code).toBe("VALIDATION_ERROR");

    // User A switches to host mode — must still receive 403 when targeting User B.
    const modeRes = await patchJson(
      app,
      "/api/v1/profile/mode",
      { active_mode: "host" },
      { Authorization: `Bearer ${userA.token}` },
    );
    expect(modeRes.status).toBe(200);
    expect(((await modeRes.json()) as ProfileResponseBody).user.active_mode).toBe("host");

    // Attempt with valid body → 403 FORBIDDEN.
    const forbiddenValidRes = await patchJson(
      app,
      `/api/v1/users/${userB.user.id}/profile`,
      { full_name: "Hijacked Beta" },
      { Authorization: `Bearer ${userA.token}` },
    );
    expect(forbiddenValidRes.status).toBe(403);
    expect(forbiddenValidRes.headers.get("cache-control")).toBe("no-store");
    expect((await forbiddenValidRes.json()) as ErrorResponseBody).toEqual({
      error: {
        code: "FORBIDDEN",
        message: FORBIDDEN_MESSAGE,
        details: {},
      },
    });

    // Attempt with empty/invalid body → still 403 FORBIDDEN (ownership checked before body parsing).
    const forbiddenInvalidBodyRes = await patchJson(
      app,
      `/api/v1/users/${userB.user.id}/profile`,
      {},
      { Authorization: `Bearer ${userA.token}` },
    );
    expect(forbiddenInvalidBodyRes.status).toBe(403);
    expect(forbiddenInvalidBodyRes.headers.get("cache-control")).toBe("no-store");
    expect(((await forbiddenInvalidBodyRes.json()) as ErrorResponseBody).error.code).toBe(
      "FORBIDDEN",
    );

    // Confirm User B row in PostgreSQL is completely untouched.
    const [dbUserB] = await db.select().from(users).where(eq(users.id, userB.user.id));
    expect(dbUserB?.fullName).toBe("User Beta");

    // User A updates own profile by ID → 200 OK.
    const selfUpdateRes = await patchJson(
      app,
      `/api/v1/users/${userA.user.id}/profile`,
      { full_name: "User Alpha Updated", bio: "Self edit via users route" },
      { Authorization: `Bearer ${userA.token}` },
    );
    expect(selfUpdateRes.status).toBe(200);
    expect(selfUpdateRes.headers.get("cache-control")).toBe("no-store");
    const selfBody = (await selfUpdateRes.json()) as ProfileResponseBody;
    expect(selfBody.user.full_name).toBe("User Alpha Updated");
    expect(selfBody.user.bio).toBe("Self edit via users route");
  });

  it("matches contracts/openapi.yaml paths and DTO shapes for profile & upload endpoints", async () => {
    const contract = loadOpenApiContract();
    const expectedPaths = [
      ["/api/v1/profile", "get"],
      ["/api/v1/profile", "patch"],
      ["/api/v1/profile/mode", "patch"],
      ["/api/v1/profile/avatar", "post"],
      ["/api/v1/users/{userId}/profile", "patch"],
      ["/uploads/{path}", "get"],
    ] as const;

    for (const [routePath, method] of expectedPaths) {
      const pathItem = contract.paths[routePath];
      expect(pathItem).toBeDefined();
      expect(pathItem?.[method]).toBeDefined();
    }

    const app = buildTestApp();
    const userA = await registerTestUser(app, "contract-a", "Contract User A");
    const userB = await registerTestUser(app, "contract-b", "Contract User B");

    const profileKeys = [...(contract.components.schemas.ProfileResponse.required ?? [])].sort();
    const userKeys = [...(contract.components.schemas.AuthUser.required ?? [])].sort();
    const errorKeys = [...(contract.components.schemas.ErrorResponse.required ?? [])].sort();
    const allowedErrorDetailKeys = Object.keys(
      contract.components.schemas.ErrorDetail.properties ?? {},
    );

    const getRes = await app.request("/api/v1/profile", {
      headers: { Authorization: `Bearer ${userA.token}` },
    });
    const getBody = (await getRes.json()) as { user: Record<string, unknown> };
    expect(Object.keys(getBody).sort()).toEqual(profileKeys);
    expect(Object.keys(getBody.user).sort()).toEqual(userKeys);

    const patchRes = await patchJson(
      app,
      "/api/v1/profile",
      { full_name: "Contract Renamed" },
      { Authorization: `Bearer ${userA.token}` },
    );
    const patchBody = (await patchRes.json()) as { user: Record<string, unknown> };
    expect(Object.keys(patchBody).sort()).toEqual(profileKeys);
    expect(Object.keys(patchBody.user).sort()).toEqual(userKeys);

    const modeRes = await patchJson(
      app,
      "/api/v1/profile/mode",
      { active_mode: "host" },
      { Authorization: `Bearer ${userA.token}` },
    );
    const modeBody = (await modeRes.json()) as { user: Record<string, unknown> };
    expect(Object.keys(modeBody).sort()).toEqual(profileKeys);
    expect(Object.keys(modeBody.user).sort()).toEqual(userKeys);

    const form = new FormData();
    form.append("avatar", new File([VALID_PNG_BYTES], "contract.png", { type: "image/png" }));
    const avatarRes = await app.request("/api/v1/profile/avatar", {
      method: "POST",
      headers: { Authorization: `Bearer ${userA.token}` },
      body: form,
    });
    const avatarBody = (await avatarRes.json()) as { user: Record<string, unknown> };
    expect(Object.keys(avatarBody).sort()).toEqual(profileKeys);
    expect(Object.keys(avatarBody.user).sort()).toEqual(userKeys);

    const selfRes = await patchJson(
      app,
      `/api/v1/users/${userA.user.id}/profile`,
      { bio: "Contract bio" },
      { Authorization: `Bearer ${userA.token}` },
    );
    const selfBody = (await selfRes.json()) as { user: Record<string, unknown> };
    expect(Object.keys(selfBody).sort()).toEqual(profileKeys);
    expect(Object.keys(selfBody.user).sort()).toEqual(userKeys);

    const forbiddenRes = await patchJson(
      app,
      `/api/v1/users/${userB.user.id}/profile`,
      { bio: "Blocked" },
      { Authorization: `Bearer ${userA.token}` },
    );
    const forbiddenBody = (await forbiddenRes.json()) as { error: Record<string, unknown> };
    expect(Object.keys(forbiddenBody).sort()).toEqual(errorKeys);
    for (const key of Object.keys(forbiddenBody.error)) {
      expect(allowedErrorDetailKeys).toContain(key);
    }
  });
});
