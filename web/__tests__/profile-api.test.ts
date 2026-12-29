import { describe, expect, it } from "vitest";
import {
  ALLOWED_AVATAR_MIME_TYPES,
  MAX_AVATAR_BYTES,
  fetchProfile,
  resolveAvatarSrc,
  updateActiveMode,
  updateModeInputSchema,
  updateProfile,
  updateProfileInputSchema,
  uploadAvatar,
  validateAvatarFile,
} from "@/lib/api/profile";
import { resolveMediaUrl } from "@/lib/format";
import type { AuthUser } from "@/types/api";

const SAMPLE_USER: AuthUser = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "alex@example.com",
  full_name: "Alex Rivera",
  phone: "+1 555 0100",
  avatar_url: "/uploads/avatars/22222222-2222-4222-8222-222222222222.png",
  bio: "Local host in Austin.",
  active_mode: "guest",
  role: "user",
  created_at: "2026-12-29T12:00:00.000Z",
};

interface CapturedRequest {
  url: string;
  init?: RequestInit;
}

function createMockFetch(
  responseFactory: (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => Response | Promise<Response>,
) {
  const calls: CapturedRequest[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return responseFactory(input, init);
  };
  return { calls, mockFetch };
}

describe("profile API client", () => {
  it("fetches the authenticated profile (GET /api/v1/profile) with credentials: include", async () => {
    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ user: SAMPLE_USER }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await fetchProfile({
      baseUrl: "http://localhost:23313/",
      headers: { Cookie: "mini_airbnb_session=tok123" },
      fetchImpl: mockFetch,
    });

    expect(result).toEqual({
      ok: true,
      data: { user: SAMPLE_USER },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://localhost:23313/api/v1/profile");
    expect(calls[0]?.init?.method).toBe("GET");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(new Headers(calls[0]?.init?.headers).get("Cookie")).toBe(
      "mini_airbnb_session=tok123",
    );
  });

  it("updates profile fields (PATCH /api/v1/profile) and maps 400 field errors", async () => {
    const updatedUser: AuthUser = {
      ...SAMPLE_USER,
      full_name: "Alex Updated",
      phone: null,
      bio: "Updated bio",
    };

    const okMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ user: updatedUser }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await updateProfile(
      { full_name: "Alex Updated", phone: null, bio: "Updated bio" },
      { baseUrl: "http://localhost:23313", fetchImpl: okMock.mockFetch },
    );

    expect(okResult).toEqual({ ok: true, data: { user: updatedUser } });
    expect(okMock.calls[0]?.url).toBe("http://localhost:23313/api/v1/profile");
    expect(okMock.calls[0]?.init?.method).toBe("PATCH");
    expect(okMock.calls[0]?.init?.credentials).toBe("include");
    expect(new Headers(okMock.calls[0]?.init?.headers).get("Content-Type")).toBe(
      "application/json",
    );
    expect(JSON.parse(String(okMock.calls[0]?.init?.body))).toEqual({
      full_name: "Alex Updated",
      phone: null,
      bio: "Updated bio",
    });

    const validationMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid request payload.",
              details: {
                issues: [
                  { path: "full_name", message: "Full name is required." },
                  { path: "bio", message: "Bio must be at most 500 characters." },
                ],
              },
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );

    const validationResult = await updateProfile(
      { full_name: "", bio: "x".repeat(501) },
      { baseUrl: "http://localhost:23313", fetchImpl: validationMock.mockFetch },
    );

    expect(validationResult).toEqual({
      ok: false,
      kind: "api",
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Invalid request payload.",
      details: {
        issues: [
          { path: "full_name", message: "Full name is required." },
          { path: "bio", message: "Bio must be at most 500 characters." },
        ],
      },
      fieldErrors: {
        full_name: "Full name is required.",
        bio: "Bio must be at most 500 characters.",
      },
    });
  });

  it("switches active mode (PATCH /api/v1/profile/mode) and handles 401 and network failure", async () => {
    const hostUser: AuthUser = { ...SAMPLE_USER, active_mode: "host" };
    const okMock = createMockFetch(
      () =>
        new Response(JSON.stringify({ user: hostUser }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const okResult = await updateActiveMode(
      { active_mode: "host" },
      { baseUrl: "http://127.0.0.1:23319", fetchImpl: okMock.mockFetch },
    );

    expect(okResult).toEqual({ ok: true, data: { user: hostUser } });
    expect(okMock.calls[0]?.url).toBe(
      "http://127.0.0.1:23319/api/v1/profile/mode",
    );
    expect(okMock.calls[0]?.init?.method).toBe("PATCH");
    expect(okMock.calls[0]?.init?.credentials).toBe("include");
    expect(JSON.parse(String(okMock.calls[0]?.init?.body))).toEqual({
      active_mode: "host",
    });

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

    const unauthResult = await updateActiveMode(
      { active_mode: "guest" },
      { baseUrl: "http://127.0.0.1:23319", fetchImpl: unauthMock.mockFetch },
    );

    expect(unauthResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 401,
      code: "UNAUTHORIZED",
    });

    const failingFetch: typeof fetch = async () => {
      throw new TypeError("fetch failed");
    };

    const networkResult = await updateActiveMode(
      { active_mode: "host" },
      { baseUrl: "http://127.0.0.1:23319", fetchImpl: failingFetch },
    );

    expect(networkResult.ok).toBe(false);
    if (!networkResult.ok) {
      expect(networkResult.kind).toBe("network");
      expect(networkResult.message).toContain("Unable to reach");
    }
  });

  it("uploads an avatar via multipart FormData without manually setting Content-Type", async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const file = new File([pngBytes], "avatar.png", { type: "image/png" });

    const { calls, mockFetch } = createMockFetch(
      () =>
        new Response(JSON.stringify({ user: SAMPLE_USER }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const result = await uploadAvatar(file, {
      baseUrl: "http://localhost:23313",
      // Even if a caller passed Content-Type, uploadAvatar strips it so boundary stays intact.
      headers: { "Content-Type": "multipart/form-data" },
      fetchImpl: mockFetch,
    });

    expect(result).toEqual({ ok: true, data: { user: SAMPLE_USER } });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://localhost:23313/api/v1/profile/avatar");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.credentials).toBe("include");
    expect(calls[0]?.init?.cache).toBe("no-store");

    const sentHeaders = new Headers(calls[0]?.init?.headers);
    expect(sentHeaders.get("Content-Type")).toBeNull();
    expect(sentHeaders.get("Accept")).toBe("application/json");

    expect(calls[0]?.init?.body).toBeInstanceOf(FormData);
    const formData = calls[0]?.init?.body as FormData;
    const uploadedField = formData.get("avatar");
    expect(uploadedField).toBeInstanceOf(File);
    expect((uploadedField as File).name).toBe("avatar.png");
  });

  it("maps 400 INVALID_FILE_TYPE, FILE_TOO_LARGE, 401, and network/abort errors on uploadAvatar", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "fake.png", {
      type: "image/png",
    });

    const invalidTypeMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "INVALID_FILE_TYPE",
              message: "Only JPEG, PNG, and WebP images are supported.",
              details: {},
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );

    const invalidTypeResult = await uploadAvatar(file, {
      baseUrl: "http://localhost:23313",
      fetchImpl: invalidTypeMock.mockFetch,
    });

    expect(invalidTypeResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 400,
      code: "INVALID_FILE_TYPE",
      message: "Only JPEG, PNG, and WebP images are supported.",
    });

    const tooLargeMock = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            error: {
              code: "FILE_TOO_LARGE",
              message: "Image file must be at most 5 MB.",
              details: { maxBytes: MAX_AVATAR_BYTES },
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    );

    const tooLargeResult = await uploadAvatar(file, {
      baseUrl: "http://localhost:23313",
      fetchImpl: tooLargeMock.mockFetch,
    });

    expect(tooLargeResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 400,
      code: "FILE_TOO_LARGE",
      details: { maxBytes: MAX_AVATAR_BYTES },
    });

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

    const unauthResult = await uploadAvatar(file, {
      baseUrl: "http://localhost:23313",
      fetchImpl: unauthMock.mockFetch,
    });

    expect(unauthResult).toMatchObject({
      ok: false,
      kind: "api",
      status: 401,
      code: "UNAUTHORIZED",
    });

    const failingFetch: typeof fetch = async () => {
      throw new TypeError("offline");
    };
    const networkResult = await uploadAvatar(file, {
      baseUrl: "http://localhost:23313",
      fetchImpl: failingFetch,
    });
    expect(networkResult).toMatchObject({
      ok: false,
      kind: "network",
    });

    const controller = new AbortController();
    controller.abort();
    const abortingFetch: typeof fetch = async () => {
      throw new DOMException("Aborted", "AbortError");
    };
    await expect(
      uploadAvatar(file, {
        baseUrl: "http://localhost:23313",
        fetchImpl: abortingFetch,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("validates profile, mode, and avatar files with client-side schemas", () => {
    expect(ALLOWED_AVATAR_MIME_TYPES).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
    expect(MAX_AVATAR_BYTES).toBe(5 * 1024 * 1024);

    // Patch without phone/bio must keep omitted keys undefined (no silent default overwrites).
    const partialParse = updateProfileInputSchema.safeParse({
      full_name: "  Alex Rivera  ",
    });
    expect(partialParse.success).toBe(true);
    if (partialParse.success) {
      expect(partialParse.data).toEqual({ full_name: "Alex Rivera" });
      expect("phone" in partialParse.data).toBe(false);
      expect("bio" in partialParse.data).toBe(false);
    }

    // Blank phone/bio clear to null.
    const clearParse = updateProfileInputSchema.safeParse({
      phone: "   ",
      bio: "",
    });
    expect(clearParse.success).toBe(true);
    if (clearParse.success) {
      expect(clearParse.data).toEqual({ phone: null, bio: null });
    }

    // Empty object and NUL bytes are rejected.
    expect(updateProfileInputSchema.safeParse({}).success).toBe(false);
    expect(
      updateProfileInputSchema.safeParse({ full_name: "Alex\0Smith" }).success,
    ).toBe(false);
    expect(
      updateProfileInputSchema.safeParse({ phone: "1".repeat(31) }).success,
    ).toBe(false);
    expect(
      updateProfileInputSchema.safeParse({ bio: "a".repeat(501) }).success,
    ).toBe(false);

    expect(updateModeInputSchema.safeParse({ active_mode: "host" }).success).toBe(
      true,
    );
    expect(
      updateModeInputSchema.safeParse({ active_mode: "admin" }).success,
    ).toBe(false);

    expect(validateAvatarFile(null)).toMatchObject({
      ok: false,
      code: "MISSING_FILE",
    });
    expect(
      validateAvatarFile(
        new File([new Uint8Array([1, 2, 3])], "photo.webp", {
          type: "image/webp",
        }),
      ),
    ).toEqual({ ok: true });
    expect(
      validateAvatarFile(new File([], "empty.png", { type: "image/png" })),
    ).toMatchObject({
      ok: false,
      code: "INVALID_FILE_TYPE",
    });
    expect(
      validateAvatarFile(
        new File([new Uint8Array([1, 2, 3])], "anim.gif", { type: "image/gif" }),
      ),
    ).toMatchObject({
      ok: false,
      code: "INVALID_FILE_TYPE",
    });
    expect(
      validateAvatarFile(
        new File([new Uint8Array(MAX_AVATAR_BYTES + 1)], "huge.jpg", {
          type: "image/jpeg",
        }),
      ),
    ).toMatchObject({
      ok: false,
      code: "FILE_TOO_LARGE",
    });
  });

  it("resolves /uploads/avatars/<uuid>.png against both dev and E2E API base URLs", () => {
    const relativeAvatar =
      "/uploads/avatars/22222222-2222-4222-8222-222222222222.png";

    expect(resolveMediaUrl(relativeAvatar, "http://localhost:23313")).toBe(
      "http://localhost:23313/uploads/avatars/22222222-2222-4222-8222-222222222222.png",
    );
    expect(resolveMediaUrl(relativeAvatar, "http://127.0.0.1:23319/")).toBe(
      "http://127.0.0.1:23319/uploads/avatars/22222222-2222-4222-8222-222222222222.png",
    );

    expect(resolveAvatarSrc(relativeAvatar, "http://localhost:23313")).toBe(
      "http://localhost:23313/uploads/avatars/22222222-2222-4222-8222-222222222222.png",
    );
    expect(resolveAvatarSrc(relativeAvatar, "http://127.0.0.1:23319")).toBe(
      "http://127.0.0.1:23319/uploads/avatars/22222222-2222-4222-8222-222222222222.png",
    );

    expect(resolveAvatarSrc(null, "http://localhost:23313")).toBeNull();
    expect(resolveAvatarSrc("   ", "http://localhost:23313")).toBeNull();
    expect(
      resolveAvatarSrc("https://evil.example/avatar.png", "http://localhost:23313"),
    ).toBeNull();
    expect(
      resolveAvatarSrc("/uploads/../etc/passwd", "http://localhost:23313"),
    ).toBeNull();
    expect(resolveAvatarSrc(relativeAvatar, "not-a-url")).toBeNull();
  });
});
