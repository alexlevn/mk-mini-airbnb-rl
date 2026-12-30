import { z } from "zod";
import {
  extractFieldErrors,
  type AuthApiResult,
  type AuthRequestOptions,
} from "@/lib/api/auth";
import {
  bookingListingSummarySchema,
  bookingStatusSchema,
} from "@/lib/api/bookings";
import {
  DEFAULT_API_BASE_URL,
  apiErrorEnvelopeSchema,
  isAbortError,
  normalizeApiBaseUrl,
} from "@/lib/api/health";
import { isValidIsoDate } from "@/lib/api/search";
import type {
  ConversationBookingSummary,
  ConversationDetailResponse,
  ConversationLastMessage,
  ConversationMessage,
  ConversationParticipant,
  ConversationResponse,
  ConversationRole,
  ConversationSummary,
  ConversationsListResponse,
  CreateOrOpenConversationInput,
  MarkConversationReadResponse,
  SendConversationMessageInput,
  SendConversationMessageResponse,
} from "@/types/api";

export const CONVERSATION_ROLES = ["guest", "host"] as const;

export const MAX_MESSAGE_BODY_LENGTH = 2000;
export const CONVERSATION_POLL_INTERVAL_MS = 5_000;
const MAX_PARTICIPANT_NAME_LENGTH = 100;

export const CONVERSATION_ROLE_LABELS: Readonly<
  Record<ConversationRole, string>
> = {
  guest: "As Guest",
  host: "As Host",
};

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

// Mirror backend NUL-byte guard so client validation matches PostgreSQL-safe server schemas.
const noNullByte = (value: string): boolean => !value.includes("\0");

const isoDateStringSchema = z
  .string()
  .refine(isValidIsoDate, "Date must be a valid YYYY-MM-DD calendar date.");

const safeNonNegativeIntSchema = z
  .number()
  .int()
  .min(0)
  .refine((value) => Number.isSafeInteger(value), "Value must be a safe integer.");

export const conversationRoleSchema: z.ZodType<ConversationRole> =
  z.enum(CONVERSATION_ROLES);

// Strict participant schema rejects private email or phone fields if ever leaked.
export const conversationParticipantSchema: z.ZodType<ConversationParticipant> =
  z
    .object({
      id: z.string().uuid(),
      full_name: z.string().min(1).max(MAX_PARTICIPANT_NAME_LENGTH),
      avatar_url: z.string().nullable(),
    })
    .strict();

export const conversationBookingSummarySchema: z.ZodType<ConversationBookingSummary> =
  z
    .object({
      id: z.string().uuid(),
      check_in: isoDateStringSchema,
      check_out: isoDateStringSchema,
      status: bookingStatusSchema,
    })
    .strict();

export const conversationLastMessageSchema: z.ZodType<ConversationLastMessage> =
  z
    .object({
      id: z.string().uuid(),
      sender_id: z.string().uuid(),
      body: z.string().min(1).max(MAX_MESSAGE_BODY_LENGTH),
      created_at: z.string().datetime(),
    })
    .strict();

// Strict summary schema rejects private keys (full_address, check_in_instructions, email, phone).
export const conversationSummarySchema: z.ZodType<ConversationSummary> = z
  .object({
    id: z.string().uuid(),
    listing_id: z.string().uuid(),
    booking_id: z.string().uuid().nullable(),
    guest_id: z.string().uuid(),
    host_id: z.string().uuid(),
    viewer_role: conversationRoleSchema,
    listing: bookingListingSummarySchema,
    booking: conversationBookingSummarySchema.nullable(),
    counterpart: conversationParticipantSchema,
    last_message: conversationLastMessageSchema.nullable(),
    unread_count: safeNonNegativeIntSchema,
    last_message_at: z.string().datetime().nullable(),
    created_at: z.string().datetime(),
  })
  .strict();

export const conversationMessageSchema: z.ZodType<ConversationMessage> = z
  .object({
    id: z.string().uuid(),
    conversation_id: z.string().uuid(),
    sender_id: z.string().uuid(),
    body: z.string().min(1).max(MAX_MESSAGE_BODY_LENGTH),
    read_at: z.string().datetime().nullable(),
    created_at: z.string().datetime(),
  })
  .strict();

export const conversationResponseSchema: z.ZodType<ConversationResponse> = z
  .object({
    conversation: conversationSummarySchema,
  })
  .strict();

export const conversationsListResponseSchema: z.ZodType<ConversationsListResponse> =
  z
    .object({
      conversations: z.array(conversationSummarySchema),
    })
    .strict();

export const conversationDetailResponseSchema: z.ZodType<ConversationDetailResponse> =
  z
    .object({
      conversation: conversationSummarySchema,
      messages: z.array(conversationMessageSchema),
    })
    .strict();

export const sendConversationMessageResponseSchema: z.ZodType<SendConversationMessageResponse> =
  z
    .object({
      message: conversationMessageSchema,
      conversation: conversationSummarySchema,
    })
    .strict();

export const markConversationReadResponseSchema: z.ZodType<MarkConversationReadResponse> =
  z
    .object({
      conversation_id: z.string().uuid(),
      marked_count: safeNonNegativeIntSchema,
      read_at: z.string().datetime(),
    })
    .strict();

export const createOrOpenConversationInputSchema = z
  .object({
    listing_id: z
      .string({ invalid_type_error: "Listing ID must be a string." })
      .uuid("Invalid listing identifier.")
      .nullish()
      .transform((value) => value ?? undefined),
    booking_id: z
      .string({ invalid_type_error: "Booking ID must be a string." })
      .uuid("Invalid booking identifier.")
      .nullish()
      .transform((value) => value ?? undefined),
  })
  .strict()
  .refine(
    (input) => input.listing_id !== undefined || input.booking_id !== undefined,
    {
      message: "Either listing_id or booking_id is required.",
    },
  );

export const sendConversationMessageInputSchema = z
  .object({
    body: z
      .string({
        required_error: "Message body is required.",
        invalid_type_error: "Message body must be a string.",
      })
      .refine(noNullByte, "Message body contains invalid characters.")
      .transform((value) => value.trim())
      .refine((value) => value.length >= 1, "Message body cannot be empty.")
      .refine(
        (value) => value.length <= MAX_MESSAGE_BODY_LENGTH,
        `Message body must be at most ${MAX_MESSAGE_BODY_LENGTH} characters.`,
      ),
  })
  .strict();

export type ConversationApiResult<T> = AuthApiResult<T>;
export type ConversationRequestOptions = AuthRequestOptions;

function compareStringsAsc(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function compareIsoTimestampsAsc(a: string, b: string): number {
  const timeA = Date.parse(a);
  const timeB = Date.parse(b);
  if (!Number.isNaN(timeA) && !Number.isNaN(timeB)) {
    return timeA - timeB;
  }
  return compareStringsAsc(a, b);
}

export function upsertConversationSummary(
  list: readonly ConversationSummary[],
  updated: ConversationSummary,
): ConversationSummary[] {
  const byId = new Map<string, ConversationSummary>();
  for (const item of list) {
    byId.set(item.id, item);
  }
  byId.set(updated.id, updated);

  // Match backend ordering: COALESCE(last_message_at, created_at) DESC, created_at DESC, id DESC.
  return Array.from(byId.values()).sort((a, b) => {
    const activityCompare = compareIsoTimestampsAsc(
      b.last_message_at ?? b.created_at,
      a.last_message_at ?? a.created_at,
    );
    if (activityCompare !== 0) {
      return activityCompare;
    }

    const createdCompare = compareIsoTimestampsAsc(b.created_at, a.created_at);
    if (createdCompare !== 0) {
      return createdCompare;
    }

    return compareStringsAsc(b.id, a.id);
  });
}

export function mergeConversationMessages(
  existing: readonly ConversationMessage[],
  incoming: readonly ConversationMessage[],
): ConversationMessage[] {
  const byId = new Map<string, ConversationMessage>();
  for (const message of existing) {
    byId.set(message.id, message);
  }
  // Incoming entries overwrite existing copies so read_at updates propagate from polling.
  for (const message of incoming) {
    byId.set(message.id, message);
  }

  // Match backend chronological ordering: created_at ASC, id ASC.
  return Array.from(byId.values()).sort((a, b) => {
    const createdCompare = compareIsoTimestampsAsc(a.created_at, b.created_at);
    if (createdCompare !== 0) {
      return createdCompare;
    }

    return compareStringsAsc(a.id, b.id);
  });
}

async function parseConversationResponse<T>(
  response: Response,
  responseSchema: z.ZodType<T>,
): Promise<ConversationApiResult<T>> {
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

async function requestConversationJson<T>(
  path: string,
  method: "GET" | "POST",
  responseSchema: z.ZodType<T>,
  body: unknown,
  options: ConversationRequestOptions = {},
): Promise<ConversationApiResult<T>> {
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
    // Propagate intentional aborts so superseded polling requests never flash an offline error.
    if (isAbortError(error, options.signal)) {
      throw error;
    }

    return {
      ok: false,
      kind: "network",
      message: NETWORK_ERROR_MESSAGE,
    };
  }

  return parseConversationResponse(response, responseSchema);
}

export function createOrOpenConversation(
  input: CreateOrOpenConversationInput,
  options?: ConversationRequestOptions,
): Promise<ConversationApiResult<ConversationResponse>> {
  return requestConversationJson(
    "/api/v1/conversations",
    "POST",
    conversationResponseSchema,
    input,
    options,
  );
}

export function fetchConversations(
  options?: ConversationRequestOptions,
): Promise<ConversationApiResult<ConversationsListResponse>> {
  return requestConversationJson(
    "/api/v1/conversations",
    "GET",
    conversationsListResponseSchema,
    undefined,
    options,
  );
}

export function fetchConversationDetail(
  conversationId: string,
  options?: ConversationRequestOptions,
): Promise<ConversationApiResult<ConversationDetailResponse>> {
  return requestConversationJson(
    `/api/v1/conversations/${encodeURIComponent(conversationId)}`,
    "GET",
    conversationDetailResponseSchema,
    undefined,
    options,
  );
}

export function sendConversationMessage(
  conversationId: string,
  input: SendConversationMessageInput,
  options?: ConversationRequestOptions,
): Promise<ConversationApiResult<SendConversationMessageResponse>> {
  return requestConversationJson(
    `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages`,
    "POST",
    sendConversationMessageResponseSchema,
    input,
    options,
  );
}

export function markConversationRead(
  conversationId: string,
  options?: ConversationRequestOptions,
): Promise<ConversationApiResult<MarkConversationReadResponse>> {
  return requestConversationJson(
    `/api/v1/conversations/${encodeURIComponent(conversationId)}/read`,
    "POST",
    markConversationReadResponseSchema,
    undefined,
    options,
  );
}
