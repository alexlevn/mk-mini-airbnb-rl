import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { AppError } from "./errors.js";
import { resolveRelativeUploadPath } from "./format.js";

export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

export type UploadCategory = "avatars" | "listings";
export type AllowedImageExtension = ".jpg" | ".png" | ".webp";
export type AllowedImageMimeType = "image/jpeg" | "image/png" | "image/webp";

export const IMAGE_MIME_BY_EXTENSION: Readonly<
  Record<AllowedImageExtension, AllowedImageMimeType>
> = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export interface DetectedImageFormat {
  readonly ext: AllowedImageExtension;
  readonly mimeType: AllowedImageMimeType;
}

export interface SavedLocalUpload {
  readonly relativePath: string;
  readonly mimeType: AllowedImageMimeType;
  readonly sizeBytes: number;
}

export interface ResolvedUploadFile {
  readonly absolutePath: string;
  readonly relativePath: string;
  readonly mimeType: AllowedImageMimeType;
}

function isAllowedImageExtension(ext: string): ext is AllowedImageExtension {
  return ext === ".jpg" || ext === ".png" || ext === ".webp";
}

// Verify actual file magic bytes instead of trusting client Content-Type or filename extensions.
export function detectImageFormat(bytes: Uint8Array): DetectedImageFormat | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: ".jpg", mimeType: "image/jpeg" };
  }

  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { ext: ".png", mimeType: "image/png" };
  }

  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ext: ".webp", mimeType: "image/webp" };
  }

  return null;
}

export function validateAvatarBytes(bytes: Uint8Array): DetectedImageFormat {
  if (bytes.byteLength > MAX_AVATAR_BYTES) {
    throw new AppError(400, "FILE_TOO_LARGE", "Image file must be at most 5 MB.", {
      maxBytes: MAX_AVATAR_BYTES,
    });
  }

  const detected = detectImageFormat(bytes);
  if (bytes.byteLength === 0 || detected === null) {
    throw new AppError(
      400,
      "INVALID_FILE_TYPE",
      "Only JPEG, PNG, and WebP images are supported.",
    );
  }

  return detected;
}

export async function saveLocalUpload(
  uploadsDir: string,
  category: UploadCategory,
  bytes: Uint8Array,
): Promise<SavedLocalUpload> {
  if (category !== "avatars" && category !== "listings") {
    throw new RangeError(`Unsupported upload category: ${String(category)}`);
  }

  const format = validateAvatarBytes(bytes);
  const fileName = `${randomUUID()}${format.ext}`;
  const categoryDir = path.resolve(uploadsDir, category);
  await fs.mkdir(categoryDir, { recursive: true });

  // Write to a sibling temp file then rename so readers never observe a half-written image.
  const tempPath = path.join(categoryDir, `.${fileName}.${randomUUID()}.tmp`);
  const finalPath = path.join(categoryDir, fileName);

  try {
    await fs.writeFile(tempPath, bytes, { mode: 0o644 });
    await fs.rename(tempPath, finalPath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    throw err;
  }

  return {
    relativePath: `/uploads/${category}/${fileName}`,
    mimeType: format.mimeType,
    sizeBytes: bytes.byteLength,
  };
}

export function resolveSafeUploadFilePath(
  uploadsDir: string,
  requestPath: string,
): ResolvedUploadFile | null {
  let normalizedRelative: string;
  try {
    normalizedRelative = resolveRelativeUploadPath(requestPath);
  } catch {
    return null;
  }

  const segments = normalizedRelative.split("/").filter((segment) => segment.length > 0);
  if (segments.length < 2 || segments[0] !== "uploads") {
    return null;
  }

  // Strip the leading "uploads" segment because uploadsDir already points to the uploads root.
  const subSegments = segments.slice(1);
  if (subSegments.some((segment) => segment.startsWith("."))) {
    return null;
  }

  const fileName = subSegments[subSegments.length - 1] ?? "";
  const ext = path.extname(fileName).toLowerCase();
  if (!isAllowedImageExtension(ext)) {
    return null;
  }

  const resolvedRoot = path.resolve(uploadsDir);
  const absolutePath = path.resolve(resolvedRoot, ...subSegments);
  const rootPrefix = resolvedRoot.endsWith(path.sep)
    ? resolvedRoot
    : `${resolvedRoot}${path.sep}`;

  if (!absolutePath.startsWith(rootPrefix)) {
    return null;
  }

  return {
    absolutePath,
    relativePath: normalizedRelative,
    mimeType: IMAGE_MIME_BY_EXTENSION[ext],
  };
}

// Cleanup runs after DB persistence succeeds, so missing files or IO errors must not fail the request.
export async function deleteLocalUploadBestEffort(
  uploadsDir: string,
  relativePath: string | null | undefined,
): Promise<boolean> {
  if (!relativePath) {
    return false;
  }

  const resolved = resolveSafeUploadFilePath(uploadsDir, relativePath);
  if (!resolved) {
    return false;
  }

  try {
    const stat = await fs.lstat(resolved.absolutePath);
    if (!stat.isFile()) {
      return false;
    }
    await fs.unlink(resolved.absolutePath);
    return true;
  } catch {
    return false;
  }
}
