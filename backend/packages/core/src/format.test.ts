import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  diffNights,
  formatDisplayDateUtc,
  formatNightlyRate,
  formatUsdCents,
  getMailerStatus,
  parseConfig,
  parseIsoDate,
  resolveRelativeUploadPath,
} from "./index.js";

describe("formatUsdCents & formatNightlyRate", () => {
  it("formats zero and whole dollar amounts without decimals", () => {
    expect(formatUsdCents(0)).toBe("$0");
    expect(formatUsdCents(12_000)).toBe("$120");
    expect(formatUsdCents(125_000)).toBe("$1,250");
    expect(formatNightlyRate(12_000)).toBe("$120 / night");
  });

  it("formats sub-dollar amounts with two decimal places", () => {
    expect(formatUsdCents(5)).toBe("$0.05");
    expect(formatUsdCents(99)).toBe("$0.99");
    expect(formatUsdCents(12_050)).toBe("$120.50");
    expect(formatUsdCents(125_005)).toBe("$1,250.05");
  });

  it("rejects negative and non-integer cent values", () => {
    expect(() => formatUsdCents(-1)).toThrow(RangeError);
    expect(() => formatUsdCents(12.5)).toThrow(RangeError);
    expect(() => formatUsdCents(Number.NaN)).toThrow(RangeError);
    expect(() => formatUsdCents(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe("parseIsoDate, formatDisplayDateUtc & diffNights", () => {
  it("parses valid UTC dates including leap day", () => {
    const leap = parseIsoDate("2028-02-29");
    expect(leap.toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(formatDisplayDateUtc("2027-05-10")).toBe("May 10, 2027");
    expect(formatDisplayDateUtc("2028-02-29")).toBe("Feb 29, 2028");
  });

  it("rejects invalid formats and nonexistent calendar dates", () => {
    expect(() => parseIsoDate("2026-02-29")).toThrow(RangeError);
    expect(() => parseIsoDate("2026-04-31")).toThrow(RangeError);
    expect(() => parseIsoDate("2026-5-1")).toThrow(RangeError);
    expect(() => parseIsoDate("2026-05-01T00:00:00Z")).toThrow(RangeError);
  });

  it("computes half-open [check_in, check_out) nights across leap year and DST boundaries", () => {
    expect(diffNights("2027-05-10", "2027-05-12")).toBe(2);
    expect(diffNights("2028-02-28", "2028-03-01")).toBe(2);
    expect(diffNights("2027-02-28", "2027-03-01")).toBe(1);
    expect(diffNights("2027-03-13", "2027-03-15")).toBe(2);
  });

  it("rejects zero or negative night stays", () => {
    expect(() => diffNights("2027-05-10", "2027-05-10")).toThrow(RangeError);
    expect(() => diffNights("2027-05-12", "2027-05-10")).toThrow(RangeError);
  });
});

describe("resolveRelativeUploadPath", () => {
  it("normalizes relative upload paths", () => {
    expect(resolveRelativeUploadPath("/uploads/listings/photo-1.jpg")).toBe(
      "/uploads/listings/photo-1.jpg",
    );
    expect(resolveRelativeUploadPath("uploads/avatars/u1.png")).toBe("/uploads/avatars/u1.png");
  });

  it("rejects absolute URLs, traversal, encoded traversal, query/fragments, null bytes, and outside paths", () => {
    expect(() => resolveRelativeUploadPath("http://localhost:23313/uploads/a.jpg")).toThrow(
      RangeError,
    );
    expect(() => resolveRelativeUploadPath("//evil.test/uploads/a.jpg")).toThrow(RangeError);
    expect(() => resolveRelativeUploadPath("/uploads/../secrets.txt")).toThrow(RangeError);
    expect(() => resolveRelativeUploadPath("/uploads/%2e%2e/secrets.txt")).toThrow(RangeError);
    expect(() => resolveRelativeUploadPath("/uploads/listings/a.jpg?x=1")).toThrow(RangeError);
    expect(() => resolveRelativeUploadPath("/uploads/listings/a.jpg#frag")).toThrow(RangeError);
    expect(() => resolveRelativeUploadPath("/uploads/a\0.jpg")).toThrow(RangeError);
    expect(() => resolveRelativeUploadPath("/other/a.jpg")).toThrow(RangeError);
  });
});

describe("parseConfig & getMailerStatus", () => {
  it("falls back to local defaults when env is empty or contains blank strings", () => {
    const config = parseConfig({
      PORT: "   ",
      DATABASE_URL: "",
      SMTP_PORT: "",
      CORS_ORIGINS: "   ",
    });

    expect(config.port).toBe(DEFAULT_CONFIG.port);
    expect(config.databaseUrl).toBe(DEFAULT_CONFIG.databaseUrl);
    expect(config.testDatabaseUrl).toBe(DEFAULT_CONFIG.testDatabaseUrl);
    expect(config.smtpHost).toBe(DEFAULT_CONFIG.smtpHost);
    expect(config.smtpPort).toBe(DEFAULT_CONFIG.smtpPort);
    expect(config.mailpitApiUrl).toBe(DEFAULT_CONFIG.mailpitApiUrl);
    expect(config.corsOrigins).toEqual(DEFAULT_CONFIG.corsOrigins);
  });

  it("strips inline comments and normalizes CORS origins", () => {
    const config = parseConfig({
      PORT: "23319 # e2e api port",
      CORS_ORIGINS: "HTTP://LOCALHOST:3514, http://127.0.0.1:23318 # test origins",
    });

    expect(config.port).toBe(23319);
    expect(config.corsOrigins).toEqual(["http://localhost:3514", "http://127.0.0.1:23318"]);
  });

  it("throws naming only invalid variable names without leaking values", () => {
    const secretValue = "mysql://super-secret-password@host/db";
    let caught: Error | undefined;
    try {
      parseConfig({ DATABASE_URL: secretValue, PORT: "not-a-port" });
    } catch (err) {
      caught = err as Error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught?.message).toContain("DATABASE_URL");
    expect(caught?.message).toContain("PORT");
    expect(caught?.message).not.toContain(secretValue);
    expect(caught?.message).not.toContain("not-a-port");
  });

  it("reports mailer status from SMTP config", () => {
    expect(getMailerStatus({ host: "127.0.0.1", port: 11414 })).toEqual({
      configured: true,
      host: "127.0.0.1",
      port: 11414,
    });
    expect(getMailerStatus({ host: "  ", port: 11414 }).configured).toBe(false);
    expect(getMailerStatus({ host: "127.0.0.1", port: 0 }).configured).toBe(false);
  });
});
