import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_CONFIG,
  DEFAULT_FROM_EMAIL,
  DUMMY_PASSWORD_HASH,
  PASSWORD_RESET_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  buildPasswordResetEmail,
  forgotPasswordSchema,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  loginSchema,
  normalizeEmail,
  parseConfig,
  registerSchema,
  resetPasswordSchema,
  sendPasswordResetEmail,
  verifyPassword,
} from "./index.js";

describe("auth-crypto", () => {
  it("exports expected session and password reset constants", () => {
    expect(SESSION_COOKIE_NAME).toBe("mini_airbnb_session");
    expect(SESSION_TTL_SECONDS).toBe(2_592_000);
    expect(PASSWORD_RESET_TTL_MS).toBe(3_600_000);
  });

  it("normalizes email by trimming whitespace and lowercasing", () => {
    expect(normalizeEmail("  Alice.Guest@Example.COM  ")).toBe("alice.guest@example.com");
  });

  it("hashes and verifies passwords with unique random salts", async () => {
    const firstHash = await hashPassword("correct-horse-battery-staple");
    const secondHash = await hashPassword("correct-horse-battery-staple");

    expect(firstHash).not.toBe(secondHash);
    expect(firstHash.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(await verifyPassword("correct-horse-battery-staple", firstHash)).toBe(true);
    expect(await verifyPassword("wrong-password", firstHash)).toBe(false);
    expect(await verifyPassword("any-password", DUMMY_PASSWORD_HASH)).toBe(false);
  });

  it("returns false for corrupted or unexpected password hash formats without throwing", async () => {
    expect(await verifyPassword("secret123", "")).toBe(false);
    expect(await verifyPassword("secret123", "not-a-valid-hash")).toBe(false);
    expect(await verifyPassword("secret123", "scrypt$16384$8$1$short$short")).toBe(false);
    expect(await verifyPassword("secret123", `scrypt$32768$8$1$${"a".repeat(32)}$${"b".repeat(128)}`)).toBe(false);
    expect(await verifyPassword("secret123", `scrypt$16384$8$1$${"z".repeat(32)}$${"b".repeat(128)}`)).toBe(false);
  });

  it("generates opaque hex tokens and deterministic SHA-256 hashes", () => {
    const sessionToken = generateOpaqueToken();
    const resetToken = generateOpaqueToken(16);

    expect(sessionToken).toMatch(/^[0-9a-f]{64}$/);
    expect(resetToken).toMatch(/^[0-9a-f]{32}$/);
    expect(sessionToken).not.toBe(generateOpaqueToken());

    const digestA = hashToken(resetToken);
    const digestB = hashToken(resetToken);
    expect(digestA).toMatch(/^[0-9a-f]{64}$/);
    expect(digestA).toBe(digestB);
    expect(digestA).not.toBe(resetToken);
  });

  it("rejects out-of-range opaque token lengths", () => {
    expect(() => generateOpaqueToken(0)).toThrow(RangeError);
    expect(() => generateOpaqueToken(8)).toThrow(RangeError);
    expect(() => generateOpaqueToken(129)).toThrow(RangeError);
    expect(() => generateOpaqueToken(16.5)).toThrow(RangeError);
  });
});

describe("auth-schemas", () => {
  it("validates registerSchema and trims email and full_name", () => {
    const valid = registerSchema.safeParse({
      email: "  Alex@Example.com  ",
      password: "password123",
      full_name: "  Alex Morgan  ",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.email).toBe("Alex@Example.com");
      expect(valid.data.full_name).toBe("Alex Morgan");
    }

    expect(
      registerSchema.safeParse({
        email: "not-an-email",
        password: "short",
        full_name: "   ",
      }).success,
    ).toBe(false);

    expect(
      registerSchema.safeParse({
        email: "alex@example.com",
        password: "a".repeat(129),
        full_name: "Alex",
      }).success,
    ).toBe(false);

    expect(
      registerSchema.safeParse({
        email: "alex@example.com",
        password: "password123",
        full_name: "Alex\0Smith",
      }).success,
    ).toBe(false);
  });

  it("validates loginSchema, forgotPasswordSchema, and resetPasswordSchema", () => {
    expect(loginSchema.safeParse({ email: "a@b.com", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "a@b.com", password: "" }).success).toBe(false);

    expect(forgotPasswordSchema.safeParse({ email: "a@b.com" }).success).toBe(true);
    expect(forgotPasswordSchema.safeParse({ email: "bad" }).success).toBe(false);

    const validReset = resetPasswordSchema.safeParse({
      token: "  abcdef1234567890  ",
      new_password: "new-password-123",
    });
    expect(validReset.success).toBe(true);
    if (validReset.success) {
      expect(validReset.data.token).toBe("abcdef1234567890");
    }

    expect(
      resetPasswordSchema.safeParse({
        token: "   ",
        new_password: "short",
      }).success,
    ).toBe(false);
  });
});

describe("WEB_BASE_URL config & password reset email", () => {
  it("defaults WEB_BASE_URL to http://localhost:3514 and strips trailing slashes on override", () => {
    expect(parseConfig({}).webBaseUrl).toBe(DEFAULT_CONFIG.webBaseUrl);
    expect(parseConfig({ WEB_BASE_URL: "   " }).webBaseUrl).toBe("http://localhost:3514");
    expect(parseConfig({ WEB_BASE_URL: "http://127.0.0.1:23318/// # e2e" }).webBaseUrl).toBe(
      "http://127.0.0.1:23318",
    );
    expect(() => parseConfig({ WEB_BASE_URL: "ftp://invalid.local" })).toThrow("WEB_BASE_URL");
  });

  it("builds password reset email with manual reset code, web link, and escaped HTML", () => {
    const token = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
    const message = buildPasswordResetEmail({
      to: "guest@example.com",
      fullName: "Alex <Guest>",
      token,
      webBaseUrl: "http://localhost:3514/",
    });

    expect(message.from).toBe(DEFAULT_FROM_EMAIL);
    expect(message.to).toBe("guest@example.com");
    expect(message.resetUrl).toBe(`http://localhost:3514/auth/reset-password?token=${token}`);
    expect(message.text).toContain(`Reset code: ${token}`);
    expect(message.text).toContain(message.resetUrl);
    expect(message.html).toContain(`<code>${token}</code>`);
    expect(message.html).toContain(`href="${message.resetUrl}"`);
    expect(message.html).toContain("Alex &lt;Guest&gt;");
    expect(message.html).not.toContain("<Guest>");

    const fallbackGreeting = buildPasswordResetEmail({
      to: "guest@example.com",
      fullName: "   ",
      token,
      webBaseUrl: "http://localhost:3514",
    });
    expect(fallbackGreeting.text).toContain("Hi there,");
  });

  it("sends password reset email through the provided transport", async () => {
    const sendMail = vi.fn().mockResolvedValue({});
    await sendPasswordResetEmail(
      { sendMail },
      {
        to: "guest@example.com",
        fullName: "Guest User",
        token: "deadbeef0123456789abcdef01234567",
        webBaseUrl: "http://127.0.0.1:23318",
      },
    );

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: DEFAULT_FROM_EMAIL,
        to: "guest@example.com",
        subject: "Reset your Mini-airbnb password",
      }),
    );
  });
});
