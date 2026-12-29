import { z } from "zod";
import {
  authUserSchema,
  extractFieldErrors,
  type AuthApiResult,
  type AuthRequestOptions,
} from "@/lib/api/auth";
import {
  DEFAULT_API_BASE_URL,
  apiErrorEnvelopeSchema,
  isAbortError,
  normalizeApiBaseUrl,
} from "@/lib/api/health";
import { resolveMediaUrl } from "@/lib/format";
import type {
  ProfileResponse,
  UpdateModeInput,
  UpdateProfileInput,
} from "@/types/api";

export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

export const ALLOWED_AVATAR_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type AllowedAvatarMimeType = (typeof ALLOWED_AVATAR_MIME_TYPES)[number];

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

// Mirror backend NUL-byte guard so form validation matches PostgreSQL-safe server schemas.
const noNullByte = (value: string): boolean => !value.includes("\0");

function optionalNullableText(label: string, maxLength: number) {
  // Keep .nullable().optional() outside .transform() so length/NUL issues preserve field paths.
  return z
    .string()
    .trim()
    .max(maxLength, `${label} must be at most ${maxLength} characters.`)
    .refine(noNullByte, `${label} contains invalid characters.`)
    .transform((value) => (value.length === 0 ? null : value))
    .nullable()
    .optional();
}

// Dedicated PATCH schema with no defaults so omitted fields are never silently overwritten.
export const updateProfileInputSchema = z
  .object({
    full_name: z
      .string()
      .trim()
      .min(1, "Full name is required.")
      .max(100, "Full name must be at most 100 characters.")
      .refine(noNullByte, "Full name contains invalid characters.")
      .optional(),
    phone: optionalNullableText("Phone", 30),
    bio: optionalNullableText("Bio", 500),
  })
  .refine(
    (data) =>
      data.full_name !== undefined ||
      data.phone !== undefined ||
      data.bio !== undefined,
    {
      message:
        "At least one profile field (full_name, phone, or bio) must be provided.",
    },
  );

export const updateModeInputSchema = z.object({
  active_mode: z.enum(["guest", "host"], {
    errorMap: () => ({
      message: "Active mode must be either 'guest' or 'host'.",
    }),
  }),
});

export const profileResponseSchema: z.ZodType<ProfileResponse> = z
  .object({
    user: authUserSchema,
  })
  .strict();

export type ProfileApiResult<T> = AuthApiResult<T>;
export type ProfileRequestOptions = AuthRequestOptions;

export type AvatarFileValidationResult =
  | {
      ok: true;
    }
  | {
      ok: false;
      code: "MISSING_FILE" | "INVALID_FILE_TYPE" | "FILE_TOO_LARGE";
      message: string;
    };

function isAllowedAvatarMimeType(value: string): value is AllowedAvatarMimeType {
  return (ALLOWED_AVATAR_MIME_TYPES as readonly string[]).includes(
    value.trim().toLowerCase(),
  );
}

export function validateAvatarFile(
  file: File | null | undefined,
): AvatarFileValidationResult {
  if (!file) {
    return {
      ok: false,
      code: "MISSING_FILE",
      message: "Avatar image file is required.",
    };
  }

  if (file.size > MAX_AVATAR_BYTES) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: "Image file must be at most 5 MB.",
    };
  }

  if (file.size <= 0 || !isAllowedAvatarMimeType(file.type)) {
    return {
      ok: false,
      code: "INVALID_FILE_TYPE",
      message: "Only JPEG, PNG, and WebP images are supported.",
    };
  }

  return { ok: true };
}

export function resolveAvatarSrc(
  avatarUrl: string | null | undefined,
  apiBaseUrl: string,
): string | null {
  if (!avatarUrl || avatarUrl.trim().length === 0) {
    return null;
  }

  try {
    return resolveMediaUrl(avatarUrl, apiBaseUrl);
  } catch {
    return null;
  }
}

async function parseProfileResponse(
  response: Response,
): Promise<ProfileApiResult<ProfileResponse>> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (response.ok) {
    const parsedData = profileResponseSchema.safeParse(payload);
    if (parsedData.success) {
      return {
        ok: true,
        data: parsedData.data,
      };
    }

    return {
      ok: false,
      kind: "api",
      status: response.status,
      code: "INVALID_RESPONSE",
      message: "The API returned an unexpected response.",
      fieldErrors: {},
    };
  }

  const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
  if (parsedError.success) {
    return {
      ok: false,
      kind: "api",
      status: response.status,
      code: parsedError.data.error.code,
      message: parsedError.data.error.message,
      details: parsedError.data.error.details,
      fieldErrors: extractFieldErrors(
        parsedError.data.error.details,
        parsedError.data.error.message,
      ),
    };
  }

  return {
    ok: false,
    kind: "api",
    status: response.status,
    code: "HTTP_ERROR",
    message: `Request failed with HTTP ${response.status}.`,
    fieldErrors: {},
  };
}

async function requestProfileJson(
  path: string,
  method: "GET" | "PATCH",
  body: unknown,
  options: ProfileRequestOptions = {},
): Promise<ProfileApiResult<ProfileResponse>> {
  const fetchFn = options.fetchImpl ?? fetch;
  const baseUrl = normalizeApiBaseUrl(options.baseUrl ?? DEFAULT_API_BASE_URL);
  const endpoint = `${baseUrl}${path}`;

  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "include",
      cache: "no-store",
      signal: options.signal,
    });
  } catch (error) {
    // Propagate intentional aborts so superseded requests never flash an offline error.
    if (isAbortError(error, options.signal)) {
      throw error;
    }

    return {
      ok: false,
      kind: "network",
      message: NETWORK_ERROR_MESSAGE,
    };
  }

  return parseProfileResponse(response);
}

export function fetchProfile(
  options?: ProfileRequestOptions,
): Promise<ProfileApiResult<ProfileResponse>> {
  return requestProfileJson("/api/v1/profile", "GET", undefined, options);
}

export function updateProfile(
  input: UpdateProfileInput,
  options?: ProfileRequestOptions,
): Promise<ProfileApiResult<ProfileResponse>> {
  return requestProfileJson("/api/v1/profile", "PATCH", input, options);
}

export function updateActiveMode(
  input: UpdateModeInput,
  options?: ProfileRequestOptions,
): Promise<ProfileApiResult<ProfileResponse>> {
  return requestProfileJson("/api/v1/profile/mode", "PATCH", input, options);
}

export async function uploadAvatar(
  file: File,
  options: ProfileRequestOptions = {},
): Promise<ProfileApiResult<ProfileResponse>> {
  const fetchFn = options.fetchImpl ?? fetch;
  const baseUrl = normalizeApiBaseUrl(options.baseUrl ?? DEFAULT_API_BASE_URL);
  const endpoint = `${baseUrl}/api/v1/profile/avatar`;

  const formData = new FormData();
  formData.append("avatar", file);

  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  // Let the browser/runtime generate the multipart boundary automatically.
  headers.delete("Content-Type");

  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method: "POST",
      headers,
      body: formData,
      credentials: "include",
      cache: "no-store",
      signal: options.signal,
    });
  } catch (error) {
    if (isAbortError(error, options.signal)) {
      throw error;
    }

    return {
      ok: false,
      kind: "network",
      message: NETWORK_ERROR_MESSAGE,
    };
  }

  return parseProfileResponse(response);
}
