import { describe, expect, it } from "vitest";
import {
  confirmPasswordReset,
  extractFieldErrors,
  extractZodFieldErrors,
  fetchCurrentUser,
  loginUser,
  logoutUser,
  registerInputSchema,
  registerUser,
  requestPasswordReset,
} from "@/lib/api/auth";
import type { AuthUser } from "@/types/api";

const SAMPLE_USER: AuthUser = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "alex@example.com",
  full_name: "Alex Rivera",
  phone: null,
  avatar_url: null,
  bio: null,
  active_mode: "guest",
  role: "user",
  created_at: "2026-12-29T12:00:00.000Z",
};

interface CapturedRequest {
  url: string;
  init?: RequestInit;
}

function createMockFetch(
  responseFactory: (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>,
) {
  const calls: CapturedRequest[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return responseFactory(input, init);
  };
  return { calls, mockFetch };
}

describe("auth API client", () => {
  it("registers a user (201) with credentials: include and no-store cache", async () => {
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            user: SAMPLE_USER,
            token: "opaque-session-token-123",
          }),
          {
            status: 201,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const result = await registerUser(
      {
        email: "alex@example.com",
        password: "Password123!",
        full_name: "Alex Rivera",
      },
      { baseUrl: "http://127.0.0.1:23313/", fetchImpl: mockFetch },
    );

    expect(result).toEqual({
      ok: true,
      data: {
        user: SAMPLE_USER,
        token: "opaque-session-token-123",
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://127.0.0.1:23313/api/v1/auth/register");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
  });

  it("maps 400 VALIDATION_ERROR details.issues into fieldErrors", async () => {
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid request payload.",
              details: {
                issues: [
                  { path: "email", message: "Enter a valid email address." },
                  {
                    path: "password",
                    message: "Password must be at least 8 characters.",
                  },
                ],
              },
            },
          }),
          {
            status: 400,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const result = await registerUser(
      { email: "bad", password: "123", full_name: "Alex" },
      { baseUrl: "http://127.0.0.1:23313", fetchImpl: mockFetch },
    );

    expect(calls[0]?.init?.credentials).toBe("include");
    expect(result).toEqual({
      ok: false,
      kind: "api",
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Invalid request payload.",
      details: {
        issues: [
          { path: "email", message: "Enter a valid email address." },
          {
            path: "password",
            message: "Password must be at least 8 characters.",
          },
        ],
      },
      fieldErrors: {
        email: "Enter a valid email address.",
        password: "Password must be at least 8 characters.",
      },
    });
  });

  it("maps 409 EMAIL_ALREADY_EXISTS details.field into fieldErrors.email", async () => {
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "EMAIL_ALREADY_EXISTS",
              message: "An account with this email already exists.",
              details: { field: "email" },
            },
          }),
          {
            status: 409,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );

    const result = await registerUser(
      {
        email: "alex@example.com",
        password: "Password123!",
        full_name: "Alex Rivera",
      },
      { baseUrl: "http://127.0.0.1:23313", fetchImpl: mockFetch },
    );

    expect(calls[0]?.init?.credentials).toBe("include");
    expect(result).toEqual({
      ok: false,
      kind: "api",
      status: 409,
      code: "EMAIL_ALREADY_EXISTS",
      message: "An account with this email already exists.",
      details: { field: "email" },
      fieldErrors: {
        email: "An account with this email already exists.",
      },
    });
  });

  it("logs in a user (200) and handles 401 INVALID_CREDENTIALS", async () => {
    const okMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            user: SAMPLE_USER,
            token: "login-token-456",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );

    const okResult = await loginUser(
      { email: "alex@example.com", password: "Password123!" },
      { baseUrl: "http://127.0.0.1:23313", fetchImpl: okMock.mockFetch },
    );

    expect(okMock.calls[0]?.url).toBe("http://127.0.0.1:23313/api/v1/auth/login");
    expect(okMock.calls[0]?.init?.credentials).toBe("include");
    expect(okResult).toEqual({
      ok: true,
      data: { user: SAMPLE_USER, token: "login-token-456" },
    });

    const invalidMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "INVALID_CREDENTIALS",
              message: "Invalid email or password.",
              details: {},
            },
          }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        ),
    );

    const invalidResult = await loginUser(
      { email: "alex@example.com", password: "wrong" },
      { baseUrl: "http://127.0.0.1:23313", fetchImpl: invalidMock.mockFetch },
    );

    expect(invalidMock.calls[0]?.init?.credentials).toBe("include");
    expect(invalidResult).toEqual({
      ok: false,
      kind: "api",
      status: 401,
      code: "INVALID_CREDENTIALS",
      message: "Invalid email or password.",
      details: {},
      fieldErrors: {},
    });
  });

  it("logs out a user (200) and sends credentials: include", async () => {
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await logoutUser({
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: mockFetch,
    });

    expect(calls[0]?.url).toBe("http://127.0.0.1:23313/api/v1/auth/logout");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(result).toEqual({ ok: true, data: { ok: true } });
  });

  it("fetches current user (200), forwards Cookie header, and handles 401 and invalid payload", async () => {
    const okMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ user: SAMPLE_USER }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await fetchCurrentUser({
      baseUrl: "http://127.0.0.1:23313",
      headers: { Cookie: "mini_airbnb_session=abc123" },
      fetchImpl: okMock.mockFetch,
    });

    expect(okMock.calls[0]?.url).toBe("http://127.0.0.1:23313/api/v1/auth/me");
    expect(okMock.calls[0]?.init?.method).toBe("GET");
    expect(okMock.calls[0]?.init?.credentials).toBe("include");
    expect(new Headers(okMock.calls[0]?.init?.headers).get("Cookie")).toBe(
      "mini_airbnb_session=abc123",
    );
    expect(okResult).toEqual({ ok: true, data: { user: SAMPLE_USER } });

    const unauthMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "UNAUTHORIZED",
              message: "Authentication is required.",
              details: {},
            },
          }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        ),
    );

    const unauthResult = await fetchCurrentUser({
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: unauthMock.mockFetch,
    });

    expect(unauthMock.calls[0]?.init?.credentials).toBe("include");
    expect(unauthResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 401,
      code: "UNAUTHORIZED",
    });

    const malformedMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ user: { id: "not-a-uuid" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const malformedResult = await fetchCurrentUser({
      baseUrl: "http://127.0.0.1:23313",
      fetchImpl: malformedMock.mockFetch,
    });

    expect(malformedResult).toEqual({
      ok: false,
      kind: "api",
      status: 200,
      code: "INVALID_RESPONSE",
      message: "The API returned an unexpected response.",
      fieldErrors: {},
    });
  });

  it("requests and confirms password reset with credentials: include", async () => {
    const forgotMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            message:
              "If an account with that email exists, password reset instructions have been sent.",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );

    const forgotResult = await requestPasswordReset(
      { email: "alex@example.com" },
      { baseUrl: "http://127.0.0.1:23313", fetchImpl: forgotMock.mockFetch },
    );

    expect(forgotMock.calls[0]?.url).toBe(
      "http://127.0.0.1:23313/api/v1/auth/forgot-password",
    );
    expect(forgotMock.calls[0]?.init?.credentials).toBe("include");
    expect(forgotResult).toEqual({
      ok: true,
      data: {
        message:
          "If an account with that email exists, password reset instructions have been sent.",
      },
    });

    const resetMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            message:
              "Your password has been reset. Please sign in with your new password.",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );

    const resetResult = await confirmPasswordReset(
      { token: "a".repeat(32), new_password: "NewPassword123!" },
      { baseUrl: "http://127.0.0.1:23313", fetchImpl: resetMock.mockFetch },
    );

    expect(resetMock.calls[0]?.url).toBe(
      "http://127.0.0.1:23313/api/v1/auth/reset-password",
    );
    expect(resetMock.calls[0]?.init?.credentials).toBe("include");
    expect(resetResult).toEqual({
      ok: true,
      data: {
        message:
          "Your password has been reset. Please sign in with your new password.",
      },
    });

    const reusedMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "RESET_TOKEN_ALREADY_USED",
              message: "This password reset code has already been used.",
              details: {},
            },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
    );

    const reusedResult = await confirmPasswordReset(
      { token: "a".repeat(32), new_password: "NewPassword123!" },
      { baseUrl: "http://127.0.0.1:23313", fetchImpl: reusedMock.mockFetch },
    );

    expect(reusedResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 409,
      code: "RESET_TOKEN_ALREADY_USED",
    });
  });

  it("classifies transport errors as network errors and rethrows AbortError", async () => {
    const failingFetch: typeof fetch = async () => {
      throw new TypeError("fetch failed");
    };

    const networkResult = await loginUser(
      { email: "alex@example.com", password: "Password123!" },
      { baseUrl: "http://127.0.0.1:23313", fetchImpl: failingFetch },
    );

    expect(networkResult.ok).toBe(false);
    if (!networkResult.ok) {
      expect(networkResult.kind).toBe("network");
      expect(networkResult.message).toContain("Unable to reach");
    }

    const controller = new AbortController();
    controller.abort();
    const abortingFetch: typeof fetch = async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    };

    await expect(
      fetchCurrentUser({
        baseUrl: "http://127.0.0.1:23313",
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("extracts field errors from API details and Zod validation errors", () => {
    expect(extractFieldErrors(undefined)).toEqual({});
    expect(
      extractFieldErrors({ field: "email" }, "Email already registered."),
    ).toEqual({
      email: "Email already registered.",
    });
    expect(extractFieldErrors({ field: "email" })).toEqual({
      email: "Please check this field.",
    });

    const parsed = registerInputSchema.safeParse({
      email: "not-an-email",
      password: "short",
      full_name: "   ",
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(extractZodFieldErrors(parsed.error)).toEqual({
        email: "Enter a valid email address.",
        password: "Password must be at least 8 characters.",
        full_name: "Full name is required.",
      });
    }
  });
});
