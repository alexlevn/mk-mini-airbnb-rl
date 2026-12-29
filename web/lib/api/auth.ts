import { z } from "zod";
import {
  DEFAULT_API_BASE_URL,
  apiErrorEnvelopeSchema,
  isAbortError,
  normalizeApiBaseUrl,
} from "@/lib/api/health";
import type {
  AuthMeResponse,
  AuthSessionResponse,
  AuthUser,
  FieldErrors,
  MessageResponse,
  OkResponse,
  ValidationIssue,
} from "@/types/api";

export const SESSION_COOKIE_NAME = "mini_airbnb_session";

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

// Mirror backend NUL-byte guard so form validation matches PostgreSQL-safe server schemas.
const noNullByte = (value: string): boolean => !value.includes("\0");

const emailSchema = z
  .string()
  .trim()
  .min(1, "Email is required.")
  .max(254, "Email must be at most 254 characters.")
  .email("Enter a valid email address.")
  .refine(noNullByte, "Email contains invalid characters.");

const newPasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(128, "Password must be at most 128 characters.")
  .refine(noNullByte, "Password contains invalid characters.");

export const registerInputSchema = z.object({
  email: emailSchema,
  password: newPasswordSchema,
  full_name: z
    .string()
    .trim()
    .min(1, "Full name is required.")
    .max(100, "Full name must be at most 100 characters.")
    .refine(noNullByte, "Full name contains invalid characters."),
});

export const loginInputSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, "Password is required.")
    .max(128, "Password must be at most 128 characters.")
    .refine(noNullByte, "Password contains invalid characters."),
});

export const forgotPasswordInputSchema = z.object({
  email: emailSchema,
});

export const resetPasswordInputSchema = z.object({
  token: z
    .string()
    .trim()
    .min(1, "Reset code is required.")
    .max(256, "Reset code must be at most 256 characters.")
    .refine(noNullByte, "Reset code contains invalid characters."),
  new_password: newPasswordSchema,
});

export type RegisterInput = z.infer<typeof registerInputSchema>;
export type LoginInput = z.infer<typeof loginInputSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordInputSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordInputSchema>;

export const authUserSchema: z.ZodType<AuthUser> = z
  .object({
    id: z.string().uuid(),
    email: z.string().email(),
    full_name: z.string(),
    phone: z.string().nullable(),
    avatar_url: z.string().nullable(),
    bio: z.string().nullable(),
    active_mode: z.enum(["guest", "host"]),
    role: z.enum(["user", "admin"]),
    created_at: z.string().datetime(),
  })
  .strict();

export const authSessionResponseSchema: z.ZodType<AuthSessionResponse> = z
  .object({
    user: authUserSchema,
    token: z.string().min(1),
  })
  .strict();

export const authMeResponseSchema: z.ZodType<AuthMeResponse> = z
  .object({
    user: authUserSchema,
  })
  .strict();

export const messageResponseSchema: z.ZodType<MessageResponse> = z
  .object({
    message: z.string().min(1),
  })
  .strict();

export const okResponseSchema: z.ZodType<OkResponse> = z
  .object({
    ok: z.literal(true),
  })
  .strict();

export const validationIssueSchema: z.ZodType<ValidationIssue> = z
  .object({
    path: z.string(),
    message: z.string().min(1),
  })
  .strict();

export type AuthApiResult<T> =
  | {
      ok: true;
      data: T;
    }
  | {
      ok: false;
      kind: "api";
      status: number;
      code: string;
      message: string;
      details?: Record<string, unknown>;
      fieldErrors: FieldErrors;
    }
  | {
      ok: false;
      kind: "network";
      message: string;
    };

export interface AuthRequestOptions {
  baseUrl?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  headers?: HeadersInit;
}

export function extractFieldErrors(
  details?: Record<string, unknown>,
  fallbackMessage?: string,
): FieldErrors {
  const fieldErrors: FieldErrors = {};
  if (!details) {
    return fieldErrors;
  }

  if (Array.isArray(details.issues)) {
    for (const rawIssue of details.issues) {
      const parsed = validationIssueSchema.safeParse(rawIssue);
      if (parsed.success) {
        const key = parsed.data.path.trim();
        if (key.length > 0 && !fieldErrors[key]) {
          fieldErrors[key] = parsed.data.message;
        }
      }
    }
  }

  if (typeof details.field === "string") {
    const key = details.field.trim();
    if (key.length > 0 && !fieldErrors[key]) {
      fieldErrors[key] = fallbackMessage ?? "Please check this field.";
    }
  }

  return fieldErrors;
}

export function extractZodFieldErrors(error: z.ZodError): FieldErrors {
  const fieldErrors: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (key.length > 0 && !fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

async function requestAuthJson<T>(
  path: string,
  method: "GET" | "POST",
  responseSchema: z.ZodType<T>,
  body: unknown,
  options: AuthRequestOptions = {},
): Promise<AuthApiResult<T>> {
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

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (response.ok) {
    const parsedData = responseSchema.safeParse(payload);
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

export function registerUser(
  input: RegisterInput,
  options?: AuthRequestOptions,
): Promise<AuthApiResult<AuthSessionResponse>> {
  return requestAuthJson(
    "/api/v1/auth/register",
    "POST",
    authSessionResponseSchema,
    input,
    options,
  );
}

export function loginUser(
  input: LoginInput,
  options?: AuthRequestOptions,
): Promise<AuthApiResult<AuthSessionResponse>> {
  return requestAuthJson(
    "/api/v1/auth/login",
    "POST",
    authSessionResponseSchema,
    input,
    options,
  );
}

export function logoutUser(
  options?: AuthRequestOptions,
): Promise<AuthApiResult<OkResponse>> {
  return requestAuthJson(
    "/api/v1/auth/logout",
    "POST",
    okResponseSchema,
    undefined,
    options,
  );
}

export function fetchCurrentUser(
  options?: AuthRequestOptions,
): Promise<AuthApiResult<AuthMeResponse>> {
  return requestAuthJson(
    "/api/v1/auth/me",
    "GET",
    authMeResponseSchema,
    undefined,
    options,
  );
}

export function requestPasswordReset(
  input: ForgotPasswordInput,
  options?: AuthRequestOptions,
): Promise<AuthApiResult<MessageResponse>> {
  return requestAuthJson(
    "/api/v1/auth/forgot-password",
    "POST",
    messageResponseSchema,
    input,
    options,
  );
}

export function confirmPasswordReset(
  input: ResetPasswordInput,
  options?: AuthRequestOptions,
): Promise<AuthApiResult<MessageResponse>> {
  return requestAuthJson(
    "/api/v1/auth/reset-password",
    "POST",
    messageResponseSchema,
    input,
    options,
  );
}
