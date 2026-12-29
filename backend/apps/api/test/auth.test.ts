import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  PASSWORD_RESET_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  hashToken,
  parseConfig,
} from "@mini-airbnb/core";
import { createDbPool, pingDatabase, sessions, users } from "@mini-airbnb/db";
import { createApp } from "../src/app.js";
import {
  buildClearSessionCookieHeader,
  buildSessionSetCookieHeader,
  parseSessionCookie,
} from "../src/lib/cookies.js";
import { extractPresentedToken } from "../src/middleware/auth-guard.js";

interface OpenApiSchemaObject {
  readonly required?: readonly string[];
  readonly properties?: Record<string, unknown>;
}

interface OpenApiDoc {
  readonly paths: Record<string, Record<string, unknown>>;
  readonly components: {
    readonly schemas: {
      readonly AuthUser: OpenApiSchemaObject;
      readonly AuthSessionResponse: OpenApiSchemaObject;
      readonly AuthMeResponse: OpenApiSchemaObject;
      readonly MessageResponse: OpenApiSchemaObject;
      readonly OkResponse: OpenApiSchemaObject;
      readonly ValidationIssue: OpenApiSchemaObject;
      readonly ErrorResponse: OpenApiSchemaObject;
      readonly ErrorDetail: OpenApiSchemaObject;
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

const config = parseConfig();
const { pool, db } = createDbPool(config.testDatabaseUrl, { max: 4 });
const createdEmails: string[] = [];
const createdMailpitIds: string[] = [];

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

function buildTestApp(options: { readonly now?: () => Date; readonly webBaseUrl?: string } = {}) {
  return createApp({
    db,
    pingDb: () => pingDatabase(db),
    mailerConfig: { host: config.smtpHost, port: config.smtpPort },
    corsOrigins: config.corsOrigins,
    webBaseUrl: options.webBaseUrl ?? config.webBaseUrl,
    cookieSecure: false,
    now: options.now,
  });
}

async function postJson(
  app: ReturnType<typeof createApp>,
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return app.request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function extractCookiePair(setCookieHeader: string | null): string {
  expect(setCookieHeader).not.toBeNull();
  const firstSegment = (setCookieHeader ?? "").split(";")[0]?.trim() ?? "";
  expect(firstSegment.startsWith(`${SESSION_COOKIE_NAME}=`)).toBe(true);
  return firstSegment;
}

async function findMailpitMessageByRecipient(
  recipientEmail: string,
  timeoutMs = 3_000,
): Promise<MailpitMessageDetail> {
  const deadline = Date.now() + timeoutMs;
  const target = recipientEmail.toLowerCase();

  while (Date.now() < deadline) {
    const listRes = await fetch(`${config.mailpitApiUrl}/api/v1/messages?limit=50`);
    expect(listRes.ok).toBe(true);
    const listBody = (await listRes.json()) as MailpitMessagesResponse;
    const match = listBody.messages.find((msg) =>
      msg.To.some((addr) => addr.Address.toLowerCase() === target),
    );
    if (match) {
      createdMailpitIds.push(match.ID);
      const detailRes = await fetch(`${config.mailpitApiUrl}/api/v1/message/${match.ID}`);
      expect(detailRes.ok).toBe(true);
      return (await detailRes.json()) as MailpitMessageDetail;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(`Timed out waiting for Mailpit message to ${recipientEmail}`);
}

afterAll(async () => {
  if (createdEmails.length > 0) {
    await db.delete(users).where(inArray(users.email, createdEmails));
  }
  if (createdMailpitIds.length > 0) {
    try {
      await fetch(`${config.mailpitApiUrl}/api/v1/messages`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ IDs: createdMailpitIds }),
      });
    } catch {
      // Ignore Mailpit cleanup failures when container is already stopping.
    }
  }
  await pool.end();
});

describe("cookie & token extraction helpers", () => {
  it("builds and parses session cookies with HttpOnly and SameSite=Lax attributes", () => {
    const setCookie = buildSessionSetCookieHeader("abc123", {
      maxAgeSeconds: SESSION_TTL_SECONDS,
      secure: false,
    });
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=abc123`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain(`Max-Age=${SESSION_TTL_SECONDS}`);
    expect(setCookie).not.toContain("Secure");

    const secureSetCookie = buildSessionSetCookieHeader("abc123", {
      maxAgeSeconds: 60,
      secure: true,
    });
    expect(secureSetCookie).toContain("Secure");

    const clearCookie = buildClearSessionCookieHeader({ secure: false });
    expect(clearCookie).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(clearCookie).toContain("HttpOnly");
    expect(clearCookie).toContain("SameSite=Lax");
    expect(clearCookie).toContain("Max-Age=0");

    expect(parseSessionCookie(`other=1; ${SESSION_COOKIE_NAME}=tok_value; foo=bar`)).toBe(
      "tok_value",
    );
    expect(parseSessionCookie(`${SESSION_COOKIE_NAME}=; ${SESSION_COOKIE_NAME}=tok_value`)).toBe(
      "tok_value",
    );
    expect(parseSessionCookie(`${SESSION_COOKIE_NAME}=`)).toBeNull();
    expect(parseSessionCookie(null)).toBeNull();
  });

  it("prioritizes Authorization Bearer over cookie and rejects malformed Authorization headers", () => {
    const bothValid = new Headers({
      Authorization: "Bearer mobile-tok",
      Cookie: `${SESSION_COOKIE_NAME}=cookie-tok`,
    });
    expect(extractPresentedToken(bothValid)).toBe("mobile-tok");

    const lowercaseBearer = new Headers({
      Authorization: "bearer lower-tok",
    });
    expect(extractPresentedToken(lowercaseBearer)).toBe("lower-tok");

    const malformedScheme = new Headers({
      Authorization: "Basic dXNlcjpwYXNz",
      Cookie: `${SESSION_COOKIE_NAME}=cookie-tok`,
    });
    expect(extractPresentedToken(malformedScheme)).toBeNull();

    const extraSpacesToken = new Headers({
      Authorization: "Bearer tok1 tok2",
      Cookie: `${SESSION_COOKIE_NAME}=cookie-tok`,
    });
    expect(extractPresentedToken(extraSpacesToken)).toBeNull();

    const emptyAuthHeader = new Headers({
      Authorization: "",
      Cookie: `${SESSION_COOKIE_NAME}=cookie-tok`,
    });
    expect(extractPresentedToken(emptyAuthHeader)).toBeNull();

    const cookieOnly = new Headers({
      Cookie: `${SESSION_COOKIE_NAME}=cookie-tok`,
    });
    expect(extractPresentedToken(cookieOnly)).toBe("cookie-tok");
  });
});

describe("/api/v1/auth/* integration tests (PostgreSQL + Mailpit)", () => {
  it("registers a user, hashes password & token in DB, sets HttpOnly cookie, and authenticates /me via cookie & Bearer", async () => {
    const app = buildTestApp();
    const rawEmail = uniqueEmail("register");
    const mixedCaseEmail = `  ${rawEmail.toUpperCase()}  `;

    const registerRes = await postJson(app, "/api/v1/auth/register", {
      email: mixedCaseEmail,
      password: "Password123!",
      full_name: "  Alex Rivera  ",
      role: "admin",
      active_mode: "host",
    });
    expect(registerRes.status).toBe(201);
    expect(registerRes.headers.get("cache-control")).toBe("no-store");

    const setCookie = registerRes.headers.get("set-cookie");
    expect(setCookie).not.toBeNull();
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain(`Max-Age=${SESSION_TTL_SECONDS}`);

    const registerBody = (await registerRes.json()) as {
      user: Record<string, unknown>;
      token: string;
    };
    expect(typeof registerBody.token).toBe("string");
    expect(registerBody.token.length).toBe(64);
    expect(registerBody.user).toMatchObject({
      email: rawEmail,
      full_name: "Alex Rivera",
      phone: null,
      avatar_url: null,
      bio: null,
      active_mode: "guest",
      role: "user",
    });
    expect(typeof registerBody.user.id).toBe("string");
    expect(typeof registerBody.user.created_at).toBe("string");
    expect(JSON.stringify(registerBody)).not.toContain("password_hash");
    expect(JSON.stringify(registerBody)).not.toContain("passwordHash");
    expect(JSON.stringify(registerBody)).not.toContain("Password123!");

    // Verify stored user & session rows never hold plaintext credentials.
    const [dbUser] = await db.select().from(users).where(eq(users.email, rawEmail)).limit(1);
    expect(dbUser).toBeDefined();
    expect(dbUser?.passwordHash.startsWith("scrypt$")).toBe(true);
    expect(dbUser?.passwordHash).not.toContain("Password123!");

    const [dbSession] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, hashToken(registerBody.token)))
      .limit(1);
    expect(dbSession).toBeDefined();
    expect(dbSession?.tokenHash).not.toBe(registerBody.token);
    expect(dbSession?.revokedAt).toBeNull();

    // Authenticate /me using the session cookie.
    const cookieHeader = extractCookiePair(setCookie);
    const cookieMeRes = await app.request("/api/v1/auth/me", {
      headers: { Cookie: cookieHeader },
    });
    expect(cookieMeRes.status).toBe(200);
    expect(await cookieMeRes.json()).toEqual({ user: registerBody.user });

    // Authenticate /me using the Authorization: Bearer header.
    const bearerMeRes = await app.request("/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${registerBody.token}` },
    });
    expect(bearerMeRes.status).toBe(200);
    expect(await bearerMeRes.json()).toEqual({ user: registerBody.user });
  });

  it("rejects duplicate emails case-insensitively with 409 EMAIL_ALREADY_EXISTS", async () => {
    const app = buildTestApp();
    const email = uniqueEmail("dup");

    const first = await postJson(app, "/api/v1/auth/register", {
      email,
      password: "Password123!",
      full_name: "First User",
    });
    expect(first.status).toBe(201);

    const duplicate = await postJson(app, "/api/v1/auth/register", {
      email: email.toUpperCase(),
      password: "AnotherPassword123!",
      full_name: "Second User",
    });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toEqual({
      error: {
        code: "EMAIL_ALREADY_EXISTS",
        message: "An account with this email already exists.",
        details: { field: "email" },
      },
    });
  });

  it("returns 400 VALIDATION_ERROR with details.issues for short passwords and malformed JSON", async () => {
    const app = buildTestApp();
    const email = uniqueEmail("shortpw");

    const shortPwRes = await postJson(app, "/api/v1/auth/register", {
      email,
      password: "short",
      full_name: "Short Password",
    });
    expect(shortPwRes.status).toBe(400);
    const shortPwBody = (await shortPwRes.json()) as {
      error: {
        code: string;
        message: string;
        details: { issues: Array<{ path: string; message: string }> };
      };
    };
    expect(shortPwBody.error.code).toBe("VALIDATION_ERROR");
    expect(Array.isArray(shortPwBody.error.details.issues)).toBe(true);
    expect(shortPwBody.error.details.issues.some((issue) => issue.path === "password")).toBe(true);

    const malformedRes = await postJson(app, "/api/v1/auth/register", "{bad json");
    expect(malformedRes.status).toBe(400);
    const malformedBody = (await malformedRes.json()) as {
      error: { code: string; message: string; details: Record<string, unknown> };
    };
    expect(malformedBody.error.code).toBe("VALIDATION_ERROR");
  });

  it("revokes the active session on logout and rejects subsequent /me calls with 401", async () => {
    const app = buildTestApp();
    const email = uniqueEmail("logout");

    const unauthLogout = await app.request("/api/v1/auth/logout", { method: "POST" });
    expect(unauthLogout.status).toBe(401);
    expect(await unauthLogout.json()).toMatchObject({
      error: { code: "UNAUTHORIZED" },
    });

    const registerRes = await postJson(app, "/api/v1/auth/register", {
      email,
      password: "Password123!",
      full_name: "Logout Tester",
    });
    expect(registerRes.status).toBe(201);
    const cookieHeader = extractCookiePair(registerRes.headers.get("set-cookie"));
    const { token } = (await registerRes.json()) as { token: string };

    const logoutRes = await app.request("/api/v1/auth/logout", {
      method: "POST",
      headers: { Cookie: cookieHeader },
    });
    expect(logoutRes.status).toBe(200);
    expect(await logoutRes.json()).toEqual({ ok: true });

    const clearSetCookie = logoutRes.headers.get("set-cookie");
    expect(clearSetCookie).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(clearSetCookie).toContain("Max-Age=0");

    // Revoked session is rejected immediately for both cookie and Bearer.
    const cookieMeAfter = await app.request("/api/v1/auth/me", {
      headers: { Cookie: cookieHeader },
    });
    expect(cookieMeAfter.status).toBe(401);

    const bearerMeAfter = await app.request("/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(bearerMeAfter.status).toBe(401);
  });

  it("enforces Authorization Bearer precedence over cookies and never falls back on invalid/malformed headers", async () => {
    const app = buildTestApp();
    const emailA = uniqueEmail("precedence-a");
    const emailB = uniqueEmail("precedence-b");

    const regA = await postJson(app, "/api/v1/auth/register", {
      email: emailA,
      password: "Password123!",
      full_name: "User A",
    });
    const cookieA = extractCookiePair(regA.headers.get("set-cookie"));

    const regB = await postJson(app, "/api/v1/auth/register", {
      email: emailB,
      password: "Password123!",
      full_name: "User B",
    });
    const bodyB = (await regB.json()) as { user: { email: string }; token: string };

    // Valid Bearer B overrides valid Cookie A.
    const bearerWins = await app.request("/api/v1/auth/me", {
      headers: {
        Cookie: cookieA,
        Authorization: `Bearer ${bodyB.token}`,
      },
    });
    expect(bearerWins.status).toBe(200);
    const bearerWinsBody = (await bearerWins.json()) as { user: { email: string } };
    expect(bearerWinsBody.user.email).toBe(emailB);

    // Unknown Bearer token with valid Cookie A must return 401 (no cookie fallback).
    const invalidBearer = await app.request("/api/v1/auth/me", {
      headers: {
        Cookie: cookieA,
        Authorization: "Bearer nonexistent-token-value",
      },
    });
    expect(invalidBearer.status).toBe(401);

    // Malformed Authorization header with valid Cookie A must return 401.
    const malformedAuth = await app.request("/api/v1/auth/me", {
      headers: {
        Cookie: cookieA,
        Authorization: "Basic dXNlcjpwYXNz",
      },
    });
    expect(malformedAuth.status).toBe(401);
  });

  it("handles login with valid and invalid credentials", async () => {
    const app = buildTestApp();
    const email = uniqueEmail("login");

    await postJson(app, "/api/v1/auth/register", {
      email,
      password: "Password123!",
      full_name: "Login Tester",
    });

    const wrongPasswordRes = await postJson(app, "/api/v1/auth/login", {
      email,
      password: "WrongPassword999!",
    });
    expect(wrongPasswordRes.status).toBe(401);
    expect(await wrongPasswordRes.json()).toEqual({
      error: {
        code: "INVALID_CREDENTIALS",
        message: "Invalid email or password.",
        details: {},
      },
    });

    const unknownEmailRes = await postJson(app, "/api/v1/auth/login", {
      email: uniqueEmail("missing"),
      password: "Password123!",
    });
    expect(unknownEmailRes.status).toBe(401);
    expect(await unknownEmailRes.json()).toMatchObject({
      error: { code: "INVALID_CREDENTIALS" },
    });

    const okLoginRes = await postJson(app, "/api/v1/auth/login", {
      email: email.toUpperCase(),
      password: "Password123!",
    });
    expect(okLoginRes.status).toBe(200);
    expect(okLoginRes.headers.get("set-cookie")).toContain(`${SESSION_COOKIE_NAME}=`);

    const okLoginBody = (await okLoginRes.json()) as {
      user: { email: string };
      token: string;
    };
    expect(okLoginBody.user.email).toBe(email);

    const meRes = await app.request("/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${okLoginBody.token}` },
    });
    expect(meRes.status).toBe(200);
  });

  it("delivers password reset email via Mailpit, resets password, revokes prior sessions, and blocks reuse", async () => {
    const app = buildTestApp({ webBaseUrl: "http://localhost:3514" });
    const email = uniqueEmail("reset");
    const unknownEmail = uniqueEmail("reset-unknown");

    const regRes = await postJson(app, "/api/v1/auth/register", {
      email,
      password: "OldPassword123!",
      full_name: "Reset User",
    });
    const { token: sessionToken1 } = (await regRes.json()) as { token: string };

    const loginRes = await postJson(app, "/api/v1/auth/login", {
      email,
      password: "OldPassword123!",
    });
    const { token: sessionToken2 } = (await loginRes.json()) as { token: string };

    // Unknown email returns the same 200 generic message without disclosing account existence.
    const unknownForgotRes = await postJson(app, "/api/v1/auth/forgot-password", {
      email: unknownEmail,
    });
    expect(unknownForgotRes.status).toBe(200);
    const unknownForgotBody = (await unknownForgotRes.json()) as { message: string };

    const forgotRes = await postJson(app, "/api/v1/auth/forgot-password", {
      email: email.toUpperCase(),
    });
    expect(forgotRes.status).toBe(200);
    const forgotBody = (await forgotRes.json()) as { message: string };
    expect(forgotBody.message).toBe(unknownForgotBody.message);

    // Verify Mailpit received an email with both manual code and web reset link.
    const mailpitMsg = await findMailpitMessageByRecipient(email);
    expect(mailpitMsg.Subject).toContain("Reset");
    const codeMatch = /Reset code:\s*([0-9a-f]{32})/i.exec(mailpitMsg.Text);
    expect(codeMatch).not.toBeNull();
    const resetCode = codeMatch?.[1] ?? "";
    expect(resetCode).toHaveLength(32);

    const expectedLink = `http://localhost:3514/auth/reset-password?token=${resetCode}`;
    expect(mailpitMsg.Text).toContain(expectedLink);
    expect(mailpitMsg.HTML).toContain(resetCode);
    expect(mailpitMsg.HTML).toContain(expectedLink);

    // Confirm no email was delivered for the non-existent email address.
    const mailpitListRes = await fetch(`${config.mailpitApiUrl}/api/v1/messages?limit=50`);
    expect(mailpitListRes.ok).toBe(true);
    const mailpitList = (await mailpitListRes.json()) as MailpitMessagesResponse;
    const unknownDeliveries = mailpitList.messages.filter((msg) =>
      msg.To.some((addr) => addr.Address.toLowerCase() === unknownEmail.toLowerCase()),
    );
    expect(unknownDeliveries).toHaveLength(0);

    // Reset password using the code from Mailpit.
    const resetRes = await postJson(app, "/api/v1/auth/reset-password", {
      token: resetCode,
      new_password: "NewPassword456!",
    });
    expect(resetRes.status).toBe(200);
    expect(await resetRes.json()).toEqual({
      message: "Your password has been reset. Please sign in with your new password.",
    });

    // Both existing sessions must be revoked immediately.
    const me1 = await app.request("/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${sessionToken1}` },
    });
    const me2 = await app.request("/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${sessionToken2}` },
    });
    expect(me1.status).toBe(401);
    expect(me2.status).toBe(401);

    // Old password fails; new password succeeds.
    const oldLogin = await postJson(app, "/api/v1/auth/login", {
      email,
      password: "OldPassword123!",
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await postJson(app, "/api/v1/auth/login", {
      email,
      password: "NewPassword456!",
    });
    expect(newLogin.status).toBe(200);

    // Reusing the same reset code returns 409 RESET_TOKEN_ALREADY_USED.
    const reuseRes = await postJson(app, "/api/v1/auth/reset-password", {
      token: resetCode,
      new_password: "AnotherPassword789!",
    });
    expect(reuseRes.status).toBe(409);
    expect(await reuseRes.json()).toMatchObject({
      error: { code: "RESET_TOKEN_ALREADY_USED" },
    });

    // Unknown token returns 400 INVALID_RESET_TOKEN.
    const invalidTokenRes = await postJson(app, "/api/v1/auth/reset-password", {
      token: "0".repeat(32),
      new_password: "AnotherPassword789!",
    });
    expect(invalidTokenRes.status).toBe(400);
    expect(await invalidTokenRes.json()).toMatchObject({
      error: { code: "INVALID_RESET_TOKEN" },
    });
  });

  it("allows only one concurrent reset-password request to consume a token", async () => {
    let capturedToken = "";
    const app = createApp({
      db,
      pingDb: () => pingDatabase(db),
      mailerConfig: { host: config.smtpHost, port: config.smtpPort },
      corsOrigins: config.corsOrigins,
      sendResetEmail: (params) => {
        capturedToken = params.token;
        return Promise.resolve();
      },
    });
    const email = uniqueEmail("race");

    await postJson(app, "/api/v1/auth/register", {
      email,
      password: "InitialPassword123!",
      full_name: "Race User",
    });
    await postJson(app, "/api/v1/auth/forgot-password", { email });
    expect(capturedToken).toHaveLength(32);

    const [resA, resB] = await Promise.all([
      postJson(app, "/api/v1/auth/reset-password", {
        token: capturedToken,
        new_password: "ConcurrentPassword1!",
      }),
      postJson(app, "/api/v1/auth/reset-password", {
        token: capturedToken,
        new_password: "ConcurrentPassword2!",
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const conflictResponse = resA.status === 409 ? resA : resB;
    expect(await conflictResponse.json()).toMatchObject({
      error: { code: "RESET_TOKEN_ALREADY_USED" },
    });
  });

  it("rejects password reset tokens expired after 60 minutes using injectable clock", async () => {
    let currentTime = new Date("2026-12-29T12:00:00.000Z");
    let capturedToken = "";

    const app = createApp({
      db,
      pingDb: () => pingDatabase(db),
      mailerConfig: { host: config.smtpHost, port: config.smtpPort },
      corsOrigins: config.corsOrigins,
      now: () => currentTime,
      sendResetEmail: (params) => {
        capturedToken = params.token;
        return Promise.resolve();
      },
    });
    const email = uniqueEmail("expiry");

    await postJson(app, "/api/v1/auth/register", {
      email,
      password: "Password123!",
      full_name: "Expiry Tester",
    });
    await postJson(app, "/api/v1/auth/forgot-password", { email });
    expect(capturedToken).toHaveLength(32);

    // Advance clock to exact 60-minute expiry boundary.
    currentTime = new Date(currentTime.getTime() + PASSWORD_RESET_TTL_MS);

    const expiredRes = await postJson(app, "/api/v1/auth/reset-password", {
      token: capturedToken,
      new_password: "NewPassword123!",
    });
    expect(expiredRes.status).toBe(400);
    expect(await expiredRes.json()).toEqual({
      error: {
        code: "RESET_TOKEN_EXPIRED",
        message: "This password reset code has expired.",
        details: {},
      },
    });
  });

  it("rejects sessions expired after SESSION_TTL_SECONDS using injectable clock", async () => {
    let currentTime = new Date("2026-12-29T12:00:00.000Z");
    const app = buildTestApp({ now: () => currentTime });
    const email = uniqueEmail("session-expiry");

    const regRes = await postJson(app, "/api/v1/auth/register", {
      email,
      password: "Password123!",
      full_name: "Session Expiry Tester",
    });
    expect(regRes.status).toBe(201);
    const { token } = (await regRes.json()) as { token: string };

    const activeMe = await app.request("/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(activeMe.status).toBe(200);

    // Advance clock to exact 30-day session expiry boundary.
    currentTime = new Date(currentTime.getTime() + SESSION_TTL_SECONDS * 1_000);

    const expiredMe = await app.request("/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(expiredMe.status).toBe(401);
    expect(await expiredMe.json()).toMatchObject({
      error: { code: "UNAUTHORIZED" },
    });
  });

  it("matches contracts/openapi.yaml paths and DTO keys across all 6 auth endpoints", async () => {
    const contract = loadOpenApiContract();
    const expectedPaths = [
      "/api/v1/auth/register",
      "/api/v1/auth/login",
      "/api/v1/auth/logout",
      "/api/v1/auth/me",
      "/api/v1/auth/forgot-password",
      "/api/v1/auth/reset-password",
    ];
    for (const apiPath of expectedPaths) {
      expect(contract.paths[apiPath]).toBeDefined();
    }

    let capturedToken = "";
    const app = createApp({
      db,
      pingDb: () => pingDatabase(db),
      mailerConfig: { host: config.smtpHost, port: config.smtpPort },
      corsOrigins: config.corsOrigins,
      sendResetEmail: (params) => {
        capturedToken = params.token;
        return Promise.resolve();
      },
    });
    const email = uniqueEmail("parity");

    const regRes = await postJson(app, "/api/v1/auth/register", {
      email,
      password: "Password123!",
      full_name: "Contract User",
    });
    const regBody = (await regRes.json()) as {
      user: Record<string, unknown>;
      token: string;
    };
    expect(Object.keys(regBody).sort()).toEqual(
      [...(contract.components.schemas.AuthSessionResponse.required ?? [])].sort(),
    );
    expect(Object.keys(regBody.user).sort()).toEqual(
      [...(contract.components.schemas.AuthUser.required ?? [])].sort(),
    );

    const meRes = await app.request("/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${regBody.token}` },
    });
    const meBody = (await meRes.json()) as { user: Record<string, unknown> };
    expect(Object.keys(meBody).sort()).toEqual(
      [...(contract.components.schemas.AuthMeResponse.required ?? [])].sort(),
    );
    expect(Object.keys(meBody.user).sort()).toEqual(
      [...(contract.components.schemas.AuthUser.required ?? [])].sort(),
    );

    const forgotRes = await postJson(app, "/api/v1/auth/forgot-password", { email });
    const forgotBody = (await forgotRes.json()) as Record<string, unknown>;
    expect(Object.keys(forgotBody).sort()).toEqual(
      [...(contract.components.schemas.MessageResponse.required ?? [])].sort(),
    );

    const resetRes = await postJson(app, "/api/v1/auth/reset-password", {
      token: capturedToken,
      new_password: "NewPassword456!",
    });
    const resetBody = (await resetRes.json()) as Record<string, unknown>;
    expect(Object.keys(resetBody).sort()).toEqual(
      [...(contract.components.schemas.MessageResponse.required ?? [])].sort(),
    );

    const loginRes = await postJson(app, "/api/v1/auth/login", {
      email,
      password: "NewPassword456!",
    });
    const loginBody = (await loginRes.json()) as {
      user: Record<string, unknown>;
      token: string;
    };
    expect(Object.keys(loginBody).sort()).toEqual(
      [...(contract.components.schemas.AuthSessionResponse.required ?? [])].sort(),
    );

    const logoutRes = await app.request("/api/v1/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    const logoutBody = (await logoutRes.json()) as Record<string, unknown>;
    expect(Object.keys(logoutBody).sort()).toEqual(
      [...(contract.components.schemas.OkResponse.required ?? [])].sort(),
    );

    const badRes = await postJson(app, "/api/v1/auth/register", {
      email: "not-an-email",
      password: "123",
      full_name: "",
    });
    const badBody = (await badRes.json()) as {
      error: {
        code: string;
        message: string;
        details: { issues: Array<Record<string, unknown>> };
      };
    };
    expect(Object.keys(badBody)).toEqual([
      ...(contract.components.schemas.ErrorResponse.required ?? []),
    ]);
    const allowedDetailKeys = Object.keys(
      contract.components.schemas.ErrorDetail.properties ?? {},
    );
    for (const key of Object.keys(badBody.error)) {
      expect(allowedDetailKeys).toContain(key);
    }
    const issueKeys = [...(contract.components.schemas.ValidationIssue.required ?? [])].sort();
    expect(badBody.error.details.issues.length).toBeGreaterThan(0);
    for (const issue of badBody.error.details.issues) {
      expect(Object.keys(issue).sort()).toEqual(issueKeys);
    }
  });
});
