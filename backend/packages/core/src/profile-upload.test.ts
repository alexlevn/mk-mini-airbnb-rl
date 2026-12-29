import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AppError,
  IMAGE_MIME_BY_EXTENSION,
  MAX_AVATAR_BYTES,
  deleteLocalUploadBestEffort,
  detectImageFormat,
  resolveSafeUploadFilePath,
  saveLocalUpload,
  updateModeSchema,
  updateProfileSchema,
  userIdParamSchema,
  validateAvatarBytes,
} from "./index.js";

const VALID_PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_JPEG_BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const VALID_WEBP_BYTES = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

describe("profile-schemas", () => {
  it("parses partial profile updates without injecting omitted keys", () => {
    const parsed = updateProfileSchema.safeParse({
      full_name: "  Alex Rivera  ",
      role: "admin",
      active_mode: "host",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({ full_name: "Alex Rivera" });
      expect("phone" in parsed.data).toBe(false);
      expect("bio" in parsed.data).toBe(false);
      expect("role" in parsed.data).toBe(false);
      expect("active_mode" in parsed.data).toBe(false);
    }
  });

  it("normalizes empty or whitespace-only phone and bio to null and trims valid values", () => {
    const cleared = updateProfileSchema.safeParse({
      phone: "",
      bio: "   \t  ",
    });
    expect(cleared.success).toBe(true);
    if (cleared.success) {
      expect(cleared.data).toEqual({ phone: null, bio: null });
    }

    const explicitNulls = updateProfileSchema.safeParse({
      phone: null,
      bio: null,
    });
    expect(explicitNulls.success).toBe(true);
    if (explicitNulls.success) {
      expect(explicitNulls.data).toEqual({ phone: null, bio: null });
    }

    const trimmed = updateProfileSchema.safeParse({
      full_name: "  Maya Chen ",
      phone: "  +1 (555) 010-2030  ",
      bio: "  Weekend host in Portland.  ",
    });
    expect(trimmed.success).toBe(true);
    if (trimmed.success) {
      expect(trimmed.data).toEqual({
        full_name: "Maya Chen",
        phone: "+1 (555) 010-2030",
        bio: "Weekend host in Portland.",
      });
    }
  });

  it("rejects empty objects, unknown-only payloads, over-length fields, and NUL bytes", () => {
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
    expect(updateProfileSchema.safeParse({ role: "admin" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ full_name: "   " }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ full_name: "a".repeat(101) }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ phone: "1".repeat(31) }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ bio: "b".repeat(501) }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ full_name: "Alex\u0000Smith" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ phone: "555\u00001234" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ bio: "Hello\u0000World" }).success).toBe(false);

    // Ensure nullable string fields surface specific field messages rather than generic union errors.
    const longPhone = updateProfileSchema.safeParse({ phone: "1".repeat(31) });
    expect(longPhone.success).toBe(false);
    if (!longPhone.success) {
      expect(longPhone.error.issues[0]?.path).toEqual(["phone"]);
      expect(longPhone.error.issues[0]?.message).toBe("Phone must be at most 30 characters.");
    }

    const nulBio = updateProfileSchema.safeParse({ bio: "Hello\u0000World" });
    expect(nulBio.success).toBe(false);
    if (!nulBio.success) {
      expect(nulBio.error.issues[0]?.path).toEqual(["bio"]);
      expect(nulBio.error.issues[0]?.message).toBe("Bio contains invalid characters.");
    }
  });

  it("validates updateModeSchema and userIdParamSchema", () => {
    expect(updateModeSchema.safeParse({ active_mode: "guest" }).success).toBe(true);
    expect(updateModeSchema.safeParse({ active_mode: "host" }).success).toBe(true);
    expect(updateModeSchema.safeParse({ active_mode: "admin" }).success).toBe(false);
    expect(updateModeSchema.safeParse({}).success).toBe(false);

    expect(
      userIdParamSchema.safeParse("550e8400-e29b-41d4-a716-446655440000").success,
    ).toBe(true);
    expect(userIdParamSchema.safeParse("not-a-uuid").success).toBe(false);
  });
});

describe("detectImageFormat & validateAvatarBytes", () => {
  it("recognizes valid JPEG, PNG, and WebP magic bytes", () => {
    expect(IMAGE_MIME_BY_EXTENSION).toEqual({
      ".jpg": "image/jpeg",
      ".png": "image/png",
      ".webp": "image/webp",
    });
    expect(detectImageFormat(VALID_JPEG_BYTES)).toEqual({
      ext: ".jpg",
      mimeType: "image/jpeg",
    });
    expect(detectImageFormat(VALID_PNG_BYTES)).toEqual({
      ext: ".png",
      mimeType: "image/png",
    });
    expect(detectImageFormat(VALID_WEBP_BYTES)).toEqual({
      ext: ".webp",
      mimeType: "image/webp",
    });
  });

  it("rejects empty buffers, plain text, SVG, truncated headers, and non-WebP RIFF files", () => {
    expect(detectImageFormat(new Uint8Array(0))).toBeNull();
    expect(detectImageFormat(new TextEncoder().encode("not an image"))).toBeNull();
    expect(detectImageFormat(new TextEncoder().encode("<svg></svg>"))).toBeNull();
    expect(detectImageFormat(Uint8Array.from([0x89, 0x50, 0x4e]))).toBeNull();
    // RIFF....WAVE (audio file, not WEBP)
    expect(
      detectImageFormat(
        Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45]),
      ),
    ).toBeNull();

    for (const invalidBytes of [
      new Uint8Array(0),
      new TextEncoder().encode("fake-png-content"),
      new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"),
    ]) {
      let caught: unknown;
      try {
        validateAvatarBytes(invalidBytes);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect((caught as AppError).statusCode).toBe(400);
      expect((caught as AppError).code).toBe("INVALID_FILE_TYPE");
    }
  });

  it("enforces MAX_AVATAR_BYTES (5 MB) limit", () => {
    const exactLimit = new Uint8Array(MAX_AVATAR_BYTES);
    exactLimit.set(VALID_PNG_BYTES, 0);
    expect(validateAvatarBytes(exactLimit)).toEqual({
      ext: ".png",
      mimeType: "image/png",
    });

    const overLimit = new Uint8Array(MAX_AVATAR_BYTES + 1);
    overLimit.set(VALID_PNG_BYTES, 0);

    let caught: unknown;
    try {
      validateAvatarBytes(overLimit);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).statusCode).toBe(400);
    expect((caught as AppError).code).toBe("FILE_TOO_LARGE");
  });
});

describe("saveLocalUpload, resolveSafeUploadFilePath & deleteLocalUploadBestEffort", () => {
  let tempUploadsDir: string;

  beforeAll(async () => {
    tempUploadsDir = await fs.mkdtemp(path.join(os.tmpdir(), "mini-airbnb-uploads-test-"));
  });

  afterAll(async () => {
    await fs.rm(tempUploadsDir, { recursive: true, force: true });
  });

  it("saves JPEG, PNG, and WebP files atomically and resolves them without double uploads/ nesting", async () => {
    const savedPng = await saveLocalUpload(tempUploadsDir, "avatars", VALID_PNG_BYTES);
    const savedJpg = await saveLocalUpload(tempUploadsDir, "avatars", VALID_JPEG_BYTES);
    const savedWebp = await saveLocalUpload(tempUploadsDir, "listings", VALID_WEBP_BYTES);

    expect(savedPng.relativePath).toMatch(/^\/uploads\/avatars\/[0-9a-f-]{36}\.png$/);
    expect(savedPng.mimeType).toBe("image/png");
    expect(savedPng.sizeBytes).toBe(VALID_PNG_BYTES.byteLength);

    expect(savedJpg.relativePath).toMatch(/^\/uploads\/avatars\/[0-9a-f-]{36}\.jpg$/);
    expect(savedJpg.mimeType).toBe("image/jpeg");

    expect(savedWebp.relativePath).toMatch(/^\/uploads\/listings\/[0-9a-f-]{36}\.webp$/);
    expect(savedWebp.mimeType).toBe("image/webp");

    const resolvedPng = resolveSafeUploadFilePath(tempUploadsDir, savedPng.relativePath);
    expect(resolvedPng).not.toBeNull();
    expect(resolvedPng?.mimeType).toBe("image/png");
    expect(resolvedPng?.absolutePath).toBe(
      path.join(tempUploadsDir, "avatars", path.basename(savedPng.relativePath)),
    );
    expect(resolvedPng?.absolutePath).not.toContain(
      `${path.sep}uploads${path.sep}uploads${path.sep}`,
    );

    const writtenBytes = await fs.readFile(resolvedPng!.absolutePath);
    expect(new Uint8Array(writtenBytes)).toEqual(VALID_PNG_BYTES);

    // Ensure no temp files were left behind.
    const avatarEntries = await fs.readdir(path.join(tempUploadsDir, "avatars"));
    expect(avatarEntries.some((entry) => entry.endsWith(".tmp"))).toBe(false);
  });

  it("rejects traversal, encoded traversal, outside paths, dotfiles, and disallowed extensions", () => {
    const badPaths = [
      "/uploads/../package.json",
      "/uploads/avatars/../../etc/passwd.png",
      "/uploads/%2e%2e/secret.png",
      "/uploads/avatars/file.svg",
      "/uploads/avatars/file.txt",
      "/uploads/avatars/file.html",
      "/uploads/avatars/.hidden.png",
      "/uploads/avatars/no-extension",
      "/other/avatars/file.png",
      "http://localhost:23313/uploads/avatars/file.png",
      "/uploads/avatars/a\0.png",
      "",
    ];

    for (const badPath of badPaths) {
      expect(resolveSafeUploadFilePath(tempUploadsDir, badPath)).toBeNull();
    }
  });

  it("deletes valid files and ignores missing or unsafe paths without throwing", async () => {
    const saved = await saveLocalUpload(tempUploadsDir, "avatars", VALID_PNG_BYTES);
    const resolved = resolveSafeUploadFilePath(tempUploadsDir, saved.relativePath);
    expect(resolved).not.toBeNull();

    const deletedFirst = await deleteLocalUploadBestEffort(tempUploadsDir, saved.relativePath);
    expect(deletedFirst).toBe(true);
    await expect(fs.stat(resolved!.absolutePath)).rejects.toThrow();

    // Deleting the same file again (ENOENT) or invalid paths must return false without throwing.
    expect(await deleteLocalUploadBestEffort(tempUploadsDir, saved.relativePath)).toBe(false);
    expect(await deleteLocalUploadBestEffort(tempUploadsDir, "/uploads/../escape.png")).toBe(false);
    expect(await deleteLocalUploadBestEffort(tempUploadsDir, null)).toBe(false);
    expect(await deleteLocalUploadBestEffort(tempUploadsDir, undefined)).toBe(false);
  });
});
