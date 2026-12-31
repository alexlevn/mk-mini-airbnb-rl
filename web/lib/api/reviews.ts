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
import type {
  CreateBookingReviewInput,
  CreateBookingReviewResponse,
  HostReviewItem,
  HostReviewListingSummary,
  HostReviewsResponse,
  ListingRatingSummary,
  ReplyToReviewInput,
  ReplyToReviewResponse,
  ReviewAuthor,
  ReviewItem,
} from "@/types/api";

export const MIN_REVIEW_RATING = 1;
export const MAX_REVIEW_RATING = 5;
export const MIN_REVIEW_COMMENT_LENGTH = 10;
export const MAX_REVIEW_COMMENT_LENGTH = 1500;
export const MAX_HOST_REPLY_LENGTH = 1000;

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

// Mirror backend NUL-byte and code-point checks so form validation matches PostgreSQL text rules.
const noNullByte = (value: string): boolean => !value.includes("\0");
const codePointLength = (value: string): number => Array.from(value).length;

const safeNonNegativeIntSchema = z
  .number()
  .int()
  .min(0)
  .refine(
    (value) => Number.isSafeInteger(value),
    "Value must be a safe integer.",
  );

// Strict author schema rejects private email or phone fields if ever leaked.
export const reviewAuthorSchema: z.ZodType<ReviewAuthor> = z
  .object({
    id: z.string().uuid(),
    full_name: z.string().min(1).max(100),
    avatar_url: z.string().nullable(),
  })
  .strict();

const reviewItemObjectSchema = z
  .object({
    id: z.string().uuid(),
    booking_id: z.string().uuid(),
    listing_id: z.string().uuid(),
    guest_id: z.string().uuid(),
    rating: z.number().int().min(MIN_REVIEW_RATING).max(MAX_REVIEW_RATING),
    comment: z
      .string()
      .refine(
        (value) => codePointLength(value.trim()) >= MIN_REVIEW_COMMENT_LENGTH,
        `Review comment must be at least ${MIN_REVIEW_COMMENT_LENGTH} characters.`,
      )
      .refine(
        (value) => codePointLength(value) <= MAX_REVIEW_COMMENT_LENGTH,
        `Review comment must be at most ${MAX_REVIEW_COMMENT_LENGTH} characters.`,
      ),
    host_reply: z
      .string()
      .refine(
        (value) => codePointLength(value.trim()) >= 1,
        "Host reply cannot be empty.",
      )
      .refine(
        (value) => codePointLength(value) <= MAX_HOST_REPLY_LENGTH,
        `Host reply must be at most ${MAX_HOST_REPLY_LENGTH} characters.`,
      )
      .nullable(),
    host_replied_at: z.string().datetime().nullable(),
    created_at: z.string().datetime(),
    guest: reviewAuthorSchema,
  })
  .strict();

export const reviewItemSchema: z.ZodType<ReviewItem> = reviewItemObjectSchema;

// Strict listing summary rejects private full_address or check_in_instructions if ever leaked.
export const hostReviewListingSummarySchema: z.ZodType<HostReviewListingSummary> =
  z
    .object({
      id: z.string().uuid(),
      title: z.string().min(1).max(120),
      city: z.string().min(1).max(100),
      neighborhood: z.string().min(1).max(100),
      cover_photo_url: z.string().nullable(),
    })
    .strict();

export const hostReviewItemSchema: z.ZodType<HostReviewItem> =
  reviewItemObjectSchema
    .extend({
      listing: hostReviewListingSummarySchema,
    })
    .strict();

export const listingRatingSummarySchema: z.ZodType<ListingRatingSummary> = z
  .object({
    listing_id: z.string().uuid(),
    avg_rating: z
      .number()
      .finite()
      .min(MIN_REVIEW_RATING)
      .max(MAX_REVIEW_RATING)
      .nullable(),
    review_count: safeNonNegativeIntSchema,
  })
  .strict();

export const createBookingReviewInputSchema: z.ZodType<CreateBookingReviewInput> =
  z
    .object({
      rating: z
        .number({
          required_error: "Rating is required.",
          invalid_type_error: `Rating must be a whole number between ${MIN_REVIEW_RATING} and ${MAX_REVIEW_RATING}.`,
        })
        .int(
          `Rating must be a whole number between ${MIN_REVIEW_RATING} and ${MAX_REVIEW_RATING}.`,
        )
        .min(
          MIN_REVIEW_RATING,
          `Rating must be at least ${MIN_REVIEW_RATING}.`,
        )
        .max(
          MAX_REVIEW_RATING,
          `Rating must be at most ${MAX_REVIEW_RATING}.`,
        ),
      comment: z
        .string({
          required_error: "Review comment is required.",
          invalid_type_error: "Review comment must be a string.",
        })
        .refine(noNullByte, "Review comment contains invalid characters.")
        .transform((value) => value.trim())
        .refine(
          (value) => codePointLength(value) >= MIN_REVIEW_COMMENT_LENGTH,
          `Review comment must be at least ${MIN_REVIEW_COMMENT_LENGTH} characters.`,
        )
        .refine(
          (value) => codePointLength(value) <= MAX_REVIEW_COMMENT_LENGTH,
          `Review comment must be at most ${MAX_REVIEW_COMMENT_LENGTH} characters.`,
        ),
    })
    .strict();

export const createBookingReviewResponseSchema: z.ZodType<CreateBookingReviewResponse> =
  z
    .object({
      review: reviewItemSchema,
      listing_rating: listingRatingSummarySchema,
    })
    .strict();

export const replyToReviewInputSchema: z.ZodType<ReplyToReviewInput> = z
  .object({
    host_reply: z
      .string({
        required_error: "Host reply is required.",
        invalid_type_error: "Host reply must be a string.",
      })
      .refine(noNullByte, "Host reply contains invalid characters.")
      .transform((value) => value.trim())
      .refine(
        (value) => codePointLength(value) >= 1,
        "Host reply cannot be empty.",
      )
      .refine(
        (value) => codePointLength(value) <= MAX_HOST_REPLY_LENGTH,
        `Host reply must be at most ${MAX_HOST_REPLY_LENGTH} characters.`,
      ),
  })
  .strict();

export const replyToReviewResponseSchema: z.ZodType<ReplyToReviewResponse> = z
  .object({
    review: reviewItemSchema,
  })
  .strict();

export const hostReviewsResponseSchema: z.ZodType<HostReviewsResponse> = z
  .object({
    reviews: z.array(hostReviewItemSchema),
  })
  .strict();

export type ReviewApiResult<T> = AuthApiResult<T>;
export type ReviewRequestOptions = AuthRequestOptions;

export interface FetchHostReviewsOptions extends ReviewRequestOptions {
  listingId?: string;
}

async function parseReviewResponse<T>(
  response: Response,
  responseSchema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<ReviewApiResult<T>> {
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

async function requestReviewJson<T>(
  path: string,
  method: "GET" | "POST",
  responseSchema: z.ZodType<T>,
  body: unknown,
  options: ReviewRequestOptions = {},
): Promise<ReviewApiResult<T>> {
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

  return parseReviewResponse(response, responseSchema, options.signal);
}

export function createBookingReview(
  bookingId: string,
  input: CreateBookingReviewInput,
  options?: ReviewRequestOptions,
): Promise<ReviewApiResult<CreateBookingReviewResponse>> {
  return requestReviewJson(
    `/api/v1/bookings/${encodeURIComponent(bookingId)}/review`,
    "POST",
    createBookingReviewResponseSchema,
    input,
    options,
  );
}

export function replyToReview(
  reviewId: string,
  input: ReplyToReviewInput,
  options?: ReviewRequestOptions,
): Promise<ReviewApiResult<ReplyToReviewResponse>> {
  return requestReviewJson(
    `/api/v1/reviews/${encodeURIComponent(reviewId)}/reply`,
    "POST",
    replyToReviewResponseSchema,
    input,
    options,
  );
}

export function fetchHostReviews(
  options: FetchHostReviewsOptions = {},
): Promise<ReviewApiResult<HostReviewsResponse>> {
  const trimmedListingId = options.listingId?.trim();
  const query =
    trimmedListingId && trimmedListingId.length > 0
      ? `?${new URLSearchParams({ listing_id: trimmedListingId }).toString()}`
      : "";

  return requestReviewJson(
    `/api/v1/host/reviews${query}`,
    "GET",
    hostReviewsResponseSchema,
    undefined,
    options,
  );
}
