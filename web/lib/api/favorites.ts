import { z } from "zod";
import {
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
import { publicListingSummarySchema } from "@/lib/api/listings";
import type {
  AddFavoriteResponse,
  FavoriteItem,
  FavoritesListResponse,
  RemoveFavoriteResponse,
} from "@/types/api";

export const FAVORITES_UPDATED_EVENT = "mini-airbnb:favorites-updated";

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

export interface FavoritesUpdatedEventDetail {
  listingId: string;
  isFavorited: boolean;
}

// Strict favorite schema reuses publicListingSummarySchema so private address fields stay rejected.
export const favoriteItemSchema: z.ZodType<FavoriteItem> = z
  .object({
    listing: publicListingSummarySchema,
    favorited_at: z.string().datetime(),
  })
  .strict();

export const favoritesListResponseSchema: z.ZodType<FavoritesListResponse> = z
  .object({
    favorites: z.array(favoriteItemSchema),
  })
  .strict();

export const addFavoriteResponseSchema: z.ZodType<AddFavoriteResponse> = z
  .object({
    favorite: favoriteItemSchema,
    is_favorited: z.literal(true),
  })
  .strict();

export const removeFavoriteResponseSchema: z.ZodType<RemoveFavoriteResponse> = z
  .object({
    listing_id: z.string().uuid(),
    is_favorited: z.literal(false),
  })
  .strict();

export type FavoriteApiResult<T> = AuthApiResult<T>;
export type FavoriteRequestOptions = AuthRequestOptions;

export function dispatchFavoritesUpdated(
  listingId: string,
  isFavorited: boolean,
): void {
  // Guard against SSR where window/CustomEvent are unavailable.
  if (
    typeof window === "undefined" ||
    typeof window.dispatchEvent !== "function" ||
    typeof CustomEvent === "undefined"
  ) {
    return;
  }

  window.dispatchEvent(
    new CustomEvent<FavoritesUpdatedEventDetail>(FAVORITES_UPDATED_EVENT, {
      detail: { listingId, isFavorited },
    }),
  );
}

async function parseFavoriteResponse<T>(
  response: Response,
  responseSchema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<FavoriteApiResult<T>> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch (error) {
    if (isAbortError(error, signal)) {
      throw error;
    }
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

async function requestFavoriteJson<T>(
  path: string,
  method: "GET" | "PUT" | "DELETE",
  responseSchema: z.ZodType<T>,
  options: FavoriteRequestOptions = {},
): Promise<FavoriteApiResult<T>> {
  const fetchFn = options.fetchImpl ?? fetch;
  const baseUrl = normalizeApiBaseUrl(options.baseUrl ?? DEFAULT_API_BASE_URL);
  const endpoint = `${baseUrl}${path}`;

  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");

  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method,
      headers,
      credentials: "include",
      cache: "no-store",
      signal: options.signal,
    });
  } catch (error) {
    // Propagate intentional aborts so superseded toggle requests never flash an offline error.
    if (isAbortError(error, options.signal)) {
      throw error;
    }

    return {
      ok: false,
      kind: "network",
      message: NETWORK_ERROR_MESSAGE,
    };
  }

  return parseFavoriteResponse(response, responseSchema, options.signal);
}

export function fetchFavorites(
  options?: FavoriteRequestOptions,
): Promise<FavoriteApiResult<FavoritesListResponse>> {
  return requestFavoriteJson(
    "/api/v1/favorites",
    "GET",
    favoritesListResponseSchema,
    options,
  );
}

export function addFavorite(
  listingId: string,
  options?: FavoriteRequestOptions,
): Promise<FavoriteApiResult<AddFavoriteResponse>> {
  return requestFavoriteJson(
    `/api/v1/favorites/${encodeURIComponent(listingId)}`,
    "PUT",
    addFavoriteResponseSchema,
    options,
  );
}

export function removeFavorite(
  listingId: string,
  options?: FavoriteRequestOptions,
): Promise<FavoriteApiResult<RemoveFavoriteResponse>> {
  return requestFavoriteJson(
    `/api/v1/favorites/${encodeURIComponent(listingId)}`,
    "DELETE",
    removeFavoriteResponseSchema,
    options,
  );
}
