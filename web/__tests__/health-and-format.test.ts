import { describe, expect, it } from "vitest";
import {
  DEFAULT_API_BASE_URL,
  fetchHealth,
  resolveApiBaseUrl,
} from "@/lib/api/health";
import {
  formatIsoDate,
  formatNightlyRate,
  formatUsdCents,
  resolveMediaUrl,
} from "@/lib/format";

describe("format helpers", () => {
  it("formats USD integer cents without floating-point drift", () => {
    expect(formatUsdCents(0)).toBe("$0");
    expect(formatUsdCents(12000)).toBe("$120");
    expect(formatUsdCents(12550)).toBe("$125.50");
    expect(formatUsdCents(123456)).toBe("$1,234.56");
    expect(formatNightlyRate(12000)).toBe("$120 / night");
    expect(formatNightlyRate(12505)).toBe("$125.05 / night");
  });

  it("rejects negative or non-integer cents", () => {
    expect(() => formatUsdCents(-1)).toThrow(RangeError);
    expect(() => formatUsdCents(12.5)).toThrow(RangeError);
    expect(() => formatUsdCents(Number.NaN)).toThrow(RangeError);
  });

  it("formats valid ISO dates in UTC and rejects invalid calendar dates", () => {
    expect(formatIsoDate("2027-05-10")).toBe("May 10, 2027");
    expect(formatIsoDate("2024-02-29")).toBe("Feb 29, 2024");
    expect(() => formatIsoDate("2025-02-29")).toThrow(RangeError);
    expect(() => formatIsoDate("2027-5-10")).toThrow(RangeError);
    expect(() => formatIsoDate("2027-05-10T00:00:00Z")).toThrow(RangeError);
  });

  it("resolves safe relative upload paths against the platform API base URL", () => {
    expect(
      resolveMediaUrl("/uploads/listings/photo-1.jpg", "http://localhost:23313"),
    ).toBe("http://localhost:23313/uploads/listings/photo-1.jpg");
    expect(
      resolveMediaUrl("uploads/avatars/host.png", "http://127.0.0.1:23313/"),
    ).toBe("http://127.0.0.1:23313/uploads/avatars/host.png");

    expect(() =>
      resolveMediaUrl("/uploads/../secrets.txt", "http://localhost:23313"),
    ).toThrow(RangeError);
    expect(() =>
      resolveMediaUrl("https://evil.example/uploads/a.png", "http://localhost:23313"),
    ).toThrow(RangeError);
    expect(() =>
      resolveMediaUrl("/images/a.png", "http://localhost:23313"),
    ).toThrow(RangeError);
    expect(() =>
      resolveMediaUrl("/uploads/a.png", "ftp://localhost:23313"),
    ).toThrow(RangeError);
  });
});

describe("fetchHealth", () => {
  it("parses a 200 HealthResponse matching contracts/openapi.yaml", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          status: "ok",
          database: "connected",
          mailer: {
            configured: true,
            host: "127.0.0.1",
            port: 11414,
          },
          timestamp: "2026-12-29T12:00:00.000Z",
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );

    const result = await fetchHealth("http://127.0.0.1:23313/", {
      fetchImpl: mockFetch,
    });

    expect(result).toEqual({
      ok: true,
      health: {
        status: "ok",
        database: "connected",
        mailer: {
          configured: true,
          host: "127.0.0.1",
          port: 11414,
        },
        timestamp: "2026-12-29T12:00:00.000Z",
      },
    });
  });

  it("parses a 503 ApiErrorEnvelope distinctly from network failures", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "Database connection is unavailable.",
            details: { dependency: "postgres" },
          },
        }),
        {
          status: 503,
          headers: { "Content-Type": "application/json" },
        },
      );

    const result = await fetchHealth("http://127.0.0.1:23313", {
      fetchImpl: mockFetch,
    });

    expect(result).toEqual({
      ok: false,
      kind: "api",
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Database connection is unavailable.",
      details: { dependency: "postgres" },
    });
  });

  it("returns an INVALID_RESPONSE API error when 200 payload violates schema", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    const result = await fetchHealth("http://127.0.0.1:23313", {
      fetchImpl: mockFetch,
    });

    expect(result).toEqual({
      ok: false,
      kind: "api",
      status: 200,
      code: "INVALID_RESPONSE",
      message: "The API returned an unexpected health payload.",
    });
  });

  it("classifies transport failures as network errors", async () => {
    const mockFetch: typeof fetch = async () => {
      throw new TypeError("fetch failed");
    };

    const result = await fetchHealth("http://127.0.0.1:23313", {
      fetchImpl: mockFetch,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe("network");
      expect(result.message).toContain("Unable to reach");
    }
  });

  it("rethrows AbortError so superseded requests do not surface as offline errors", async () => {
    const controller = new AbortController();
    controller.abort();

    const mockFetch: typeof fetch = async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    };

    await expect(
      fetchHealth("http://127.0.0.1:23313", {
        fetchImpl: mockFetch,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("normalizes empty strings and trailing slashes when resolving API base URL", () => {
    expect(resolveApiBaseUrl("", "  ", undefined)).toBe(DEFAULT_API_BASE_URL);
    expect(
      resolveApiBaseUrl("   ", "http://127.0.0.1:23319///"),
    ).toBe("http://127.0.0.1:23319");
  });
});
