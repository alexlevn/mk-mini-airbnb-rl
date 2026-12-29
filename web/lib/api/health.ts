import { z } from "zod";
import type { ApiErrorEnvelope, HealthResponse } from "@/types/api";

export const DEFAULT_API_BASE_URL = "http://localhost:23313";

export const mailerStatusSchema = z
  .object({
    configured: z.boolean(),
    host: z.string().min(1),
    port: z.number().int().min(1).max(65535),
  })
  .strict();

export const healthResponseSchema: z.ZodType<HealthResponse> = z
  .object({
    status: z.literal("ok"),
    database: z.literal("connected"),
    mailer: mailerStatusSchema,
    timestamp: z.string().datetime(),
  })
  .strict();

export const apiErrorEnvelopeSchema: z.ZodType<ApiErrorEnvelope> = z
  .object({
    error: z
      .object({
        code: z.string().min(1),
        message: z.string().min(1),
        details: z.record(z.string(), z.unknown()).optional(),
      })
      .strict(),
  })
  .strict();

export type HealthFetchResult =
  | {
      ok: true;
      health: HealthResponse;
    }
  | {
      ok: false;
      kind: "api";
      status: number;
      code: string;
      message: string;
      details?: Record<string, unknown>;
    }
  | {
      ok: false;
      kind: "network";
      message: string;
    };

export interface FetchHealthOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export function normalizeApiBaseUrl(baseUrl?: string): string {
  const trimmed = (baseUrl ?? "").trim().replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : DEFAULT_API_BASE_URL;
}

export function resolveApiBaseUrl(
  ...candidates: ReadonlyArray<string | undefined>
): string {
  for (const candidate of candidates) {
    const trimmed = (candidate ?? "").trim().replace(/\/+$/, "");
    if (trimmed.length > 0) {
      return trimmed;
    }
  }

  return DEFAULT_API_BASE_URL;
}

export function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) {
    return true;
  }

  return (
    (error instanceof DOMException || error instanceof Error) &&
    error.name === "AbortError"
  );
}

export async function fetchHealth(
  baseUrl: string = DEFAULT_API_BASE_URL,
  options: FetchHealthOptions = {},
): Promise<HealthFetchResult> {
  const fetchFn = options.fetchImpl ?? fetch;
  const endpoint = `${normalizeApiBaseUrl(baseUrl)}/health`;

  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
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
      message:
        "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
    };
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (response.ok) {
    const parsedHealth = healthResponseSchema.safeParse(payload);
    if (parsedHealth.success) {
      return {
        ok: true,
        health: parsedHealth.data,
      };
    }

    return {
      ok: false,
      kind: "api",
      status: response.status,
      code: "INVALID_RESPONSE",
      message: "The API returned an unexpected health payload.",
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
    };
  }

  return {
    ok: false,
    kind: "api",
    status: response.status,
    code: "HTTP_ERROR",
    message: `Health check failed with HTTP ${response.status}.`,
  };
}
