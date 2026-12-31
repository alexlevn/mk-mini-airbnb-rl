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
import {
  CANCELLATION_POLICIES,
  MAX_LISTING_PRICE_CENTS,
  PROPERTY_TYPES,
} from "@/lib/api/listings";
import {
  MAX_SEARCH_GUESTS,
  MAX_STAY_NIGHTS,
  calculateStayNights,
  isValidIsoDate,
  publicListingHostSchema,
} from "@/lib/api/search";
import { reviewItemSchema } from "@/lib/api/reviews";
import type {
  BookingGuestSummary,
  BookingListingSummary,
  BookingRequestResponse,
  BookingStatus,
  BookingStatusGroup,
  CancelBookingPreview,
  CancelBookingPreviewResponse,
  CancelPenaltyType,
  ConfirmHostBookingResponse,
  CreateBookingInput,
  DeclineHostBookingInput,
  GuestBookingDetail,
  GuestBookingSummary,
  GuestCancelBookingInput,
  GuestTripsResponse,
  HostBookingDetail,
  HostBookingResponse,
  HostBookingsResponse,
  HostCancelBookingInput,
} from "@/types/api";

export const BOOKING_STATUSES = [
  "pending",
  "confirmed",
  "declined",
  "cancelled_by_guest",
  "cancelled_by_host",
  "expired",
  "completed",
] as const;

export const BOOKING_STATUS_GROUPS = [
  "pending",
  "upcoming",
  "completed",
  "cancelled",
] as const;

export const CANCEL_PENALTY_TYPES = ["free_cancel", "late_cancel"] as const;

export const MAX_GUEST_NOTE_LENGTH = 500;
export const MAX_HOST_DECLINE_REASON_LENGTH = 500;
export const MAX_CANCEL_REASON_LENGTH = 500;

export const BOOKING_STATUS_LABELS: Readonly<Record<BookingStatus, string>> = {
  pending: "Pending approval",
  confirmed: "Confirmed",
  declined: "Declined",
  cancelled_by_guest: "Cancelled by guest",
  cancelled_by_host: "Cancelled by host",
  expired: "Expired",
  completed: "Completed",
};

export const BOOKING_STATUS_GROUP_LABELS: Readonly<
  Record<BookingStatusGroup, string>
> = {
  pending: "Pending",
  upcoming: "Upcoming",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const CANCEL_PENALTY_TYPE_LABELS: Readonly<
  Record<CancelPenaltyType, string>
> = {
  free_cancel: "Free cancellation",
  late_cancel: "Late cancellation",
};

export interface BookingGroupCounts {
  all: number;
  pending: number;
  upcoming: number;
  completed: number;
  cancelled: number;
}

export function matchesBookingStatusGroup(
  status: BookingStatus,
  group: BookingStatusGroup,
): boolean {
  switch (group) {
    case "pending":
      return status === "pending";
    case "upcoming":
      return status === "confirmed";
    case "completed":
      return status === "completed";
    case "cancelled":
      return (
        status === "cancelled_by_guest" ||
        status === "cancelled_by_host" ||
        status === "declined" ||
        status === "expired"
      );
  }
}

export function countBookingsByGroup(
  items: readonly { status: BookingStatus }[],
): BookingGroupCounts {
  const counts: BookingGroupCounts = {
    all: items.length,
    pending: 0,
    upcoming: 0,
    completed: 0,
    cancelled: 0,
  };

  for (const item of items) {
    switch (item.status) {
      case "pending":
        counts.pending += 1;
        break;
      case "confirmed":
        counts.upcoming += 1;
        break;
      case "completed":
        counts.completed += 1;
        break;
      case "cancelled_by_guest":
      case "cancelled_by_host":
      case "declined":
      case "expired":
        counts.cancelled += 1;
        break;
    }
  }

  return counts;
}

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

const UTC_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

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

const safePositiveIntSchema = z
  .number()
  .int()
  .min(1)
  .refine((value) => Number.isSafeInteger(value), "Value must be a safe integer.");

export const bookingStatusSchema: z.ZodType<BookingStatus> =
  z.enum(BOOKING_STATUSES);

export const bookingStatusGroupSchema: z.ZodType<BookingStatusGroup> = z.enum(
  BOOKING_STATUS_GROUPS,
);

export const cancelPenaltyTypeSchema: z.ZodType<CancelPenaltyType> =
  z.enum(CANCEL_PENALTY_TYPES);

export const cancelBookingPreviewSchema: z.ZodType<CancelBookingPreview> = z
  .object({
    booking_id: z.string().uuid(),
    status: z.enum(["pending", "confirmed"]),
    cancellation_policy: z.enum(CANCELLATION_POLICIES),
    cancel_penalty_type: cancelPenaltyTypeSchema,
    cancel_penalty_cents: safeNonNegativeIntSchema,
    total_price_cents: safePositiveIntSchema,
    nightly_price_snapshot_cents: z
      .number()
      .int()
      .min(1)
      .max(MAX_LISTING_PRICE_CENTS),
    free_cancel_deadline: z.string().datetime().nullable(),
    evaluated_at: z.string().datetime(),
  })
  .strict();

export const cancelBookingPreviewResponseSchema: z.ZodType<CancelBookingPreviewResponse> =
  z
    .object({
      preview: cancelBookingPreviewSchema,
    })
    .strict();

// Strict summary schema rejects private full_address or check_in_instructions if ever leaked.
export const bookingListingSummarySchema: z.ZodType<BookingListingSummary> = z
  .object({
    id: z.string().uuid(),
    title: z.string().min(1).max(120),
    property_type: z.enum(PROPERTY_TYPES),
    city: z.string().min(1).max(100),
    neighborhood: z.string().min(1).max(100),
    cover_photo_url: z.string().nullable(),
  })
  .strict();

const guestBookingSummaryObjectSchema = z
  .object({
    id: z.string().uuid(),
    listing_id: z.string().uuid(),
    guest_id: z.string().uuid(),
    check_in: isoDateStringSchema,
    check_out: isoDateStringSchema,
    nights: z.number().int().min(1).max(MAX_STAY_NIGHTS),
    guests_count: z.number().int().min(1).max(MAX_SEARCH_GUESTS),
    nightly_price_snapshot_cents: z
      .number()
      .int()
      .min(1)
      .max(MAX_LISTING_PRICE_CENTS),
    cleaning_fee_snapshot_cents: z
      .number()
      .int()
      .min(0)
      .max(MAX_LISTING_PRICE_CENTS),
    total_price_cents: safePositiveIntSchema,
    cancellation_policy_snapshot: z.enum(CANCELLATION_POLICIES),
    status: bookingStatusSchema,
    expires_at: z.string().datetime(),
    created_at: z.string().datetime(),
    has_review: z.boolean(),
    listing: bookingListingSummarySchema,
    host: publicListingHostSchema,
  })
  .strict();

export const guestBookingSummarySchema: z.ZodType<GuestBookingSummary> =
  guestBookingSummaryObjectSchema;

export const guestBookingDetailSchema: z.ZodType<GuestBookingDetail> =
  guestBookingSummaryObjectSchema
    .extend({
      guest_note: z.string().max(MAX_GUEST_NOTE_LENGTH).nullable(),
      host_decline_reason: z
        .string()
        .max(MAX_HOST_DECLINE_REASON_LENGTH)
        .nullable(),
      cancel_reason: z.string().max(MAX_CANCEL_REASON_LENGTH).nullable(),
      cancel_penalty_type: cancelPenaltyTypeSchema.nullable(),
      cancel_penalty_cents: safeNonNegativeIntSchema.nullable(),
      confirmed_at: z.string().datetime().nullable(),
      cancelled_at: z.string().datetime().nullable(),
      updated_at: z.string().datetime(),
      review: reviewItemSchema.nullable(),
      full_address: z.string().min(1).max(300).optional(),
      check_in_instructions: z.string().max(1000).nullable().optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
      // Enforce privacy gate client-side so unconfirmed bookings reject leaked address keys.
      const isUnlockedStatus =
        data.status === "confirmed" || data.status === "completed";
      if (!isUnlockedStatus) {
        if (data.full_address !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["full_address"],
            message:
              "Private address is only permitted for confirmed or completed bookings.",
          });
        }
        if (data.check_in_instructions !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["check_in_instructions"],
            message:
              "Check-in instructions are only permitted for confirmed or completed bookings.",
          });
        }
      }
    });

export const bookingRequestResponseSchema: z.ZodType<BookingRequestResponse> = z
  .object({
    booking: guestBookingDetailSchema,
  })
  .strict();

export const guestTripsResponseSchema: z.ZodType<GuestTripsResponse> = z
  .object({
    trips: z.array(guestBookingSummarySchema),
  })
  .strict();

// Strict guest summary rejects private email or phone fields if ever leaked.
export const bookingGuestSummarySchema: z.ZodType<BookingGuestSummary> = z
  .object({
    id: z.string().uuid(),
    full_name: z.string().min(1).max(100),
    avatar_url: z.string().nullable(),
  })
  .strict();

export const hostBookingDetailSchema: z.ZodType<HostBookingDetail> = z
  .object({
    id: z.string().uuid(),
    listing_id: z.string().uuid(),
    guest_id: z.string().uuid(),
    check_in: isoDateStringSchema,
    check_out: isoDateStringSchema,
    nights: z.number().int().min(1).max(MAX_STAY_NIGHTS),
    guests_count: z.number().int().min(1).max(MAX_SEARCH_GUESTS),
    nightly_price_snapshot_cents: z
      .number()
      .int()
      .min(1)
      .max(MAX_LISTING_PRICE_CENTS),
    cleaning_fee_snapshot_cents: z
      .number()
      .int()
      .min(0)
      .max(MAX_LISTING_PRICE_CENTS),
    total_price_cents: safePositiveIntSchema,
    cancellation_policy_snapshot: z.enum(CANCELLATION_POLICIES),
    status: bookingStatusSchema,
    guest_note: z.string().max(MAX_GUEST_NOTE_LENGTH).nullable(),
    host_decline_reason: z
      .string()
      .max(MAX_HOST_DECLINE_REASON_LENGTH)
      .nullable(),
    cancel_reason: z.string().max(MAX_GUEST_NOTE_LENGTH).nullable(),
    cancel_penalty_type: cancelPenaltyTypeSchema.nullable(),
    cancel_penalty_cents: safeNonNegativeIntSchema.nullable(),
    expires_at: z.string().datetime(),
    confirmed_at: z.string().datetime().nullable(),
    cancelled_at: z.string().datetime().nullable(),
    created_at: z.string().datetime(),
    updated_at: z.string().datetime(),
    listing: bookingListingSummarySchema,
    guest: bookingGuestSummarySchema,
  })
  .strict();

export const hostBookingsResponseSchema: z.ZodType<HostBookingsResponse> = z
  .object({
    bookings: z.array(hostBookingDetailSchema),
  })
  .strict();

export const hostBookingResponseSchema: z.ZodType<HostBookingResponse> = z
  .object({
    booking: hostBookingDetailSchema,
  })
  .strict();

export const confirmHostBookingResponseSchema: z.ZodType<ConfirmHostBookingResponse> =
  z
    .object({
      booking: hostBookingDetailSchema,
      auto_declined_count: safeNonNegativeIntSchema,
    })
    .strict();

const hostDeclineReasonInputSchema = z
  .string({ invalid_type_error: "Decline reason must be text." })
  .trim()
  .max(
    MAX_HOST_DECLINE_REASON_LENGTH,
    `Decline reason must be at most ${MAX_HOST_DECLINE_REASON_LENGTH} characters.`,
  )
  .refine(noNullByte, "Decline reason contains invalid characters.")
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null);

export const declineHostBookingInputSchema = z
  .object({
    host_decline_reason: hostDeclineReasonInputSchema,
  })
  .strict();

const guestCancelReasonInputSchema = z
  .string({ invalid_type_error: "Cancellation reason must be text." })
  .trim()
  .max(
    MAX_CANCEL_REASON_LENGTH,
    `Cancellation reason must be at most ${MAX_CANCEL_REASON_LENGTH} characters.`,
  )
  .refine(noNullByte, "Cancellation reason contains invalid characters.")
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null);

export const guestCancelBookingInputSchema = z
  .object({
    cancel_reason: guestCancelReasonInputSchema,
  })
  .strict();

export const hostCancelBookingInputSchema = z
  .object({
    cancel_reason: z
      .string({
        required_error:
          "Please provide a reason for cancelling this confirmed booking.",
        invalid_type_error: "Cancellation reason must be text.",
      })
      .trim()
      .min(
        1,
        "Please provide a reason for cancelling this confirmed booking.",
      )
      .max(
        MAX_CANCEL_REASON_LENGTH,
        `Cancellation reason must be at most ${MAX_CANCEL_REASON_LENGTH} characters.`,
      )
      .refine(noNullByte, "Cancellation reason contains invalid characters."),
  })
  .strict();

const guestNoteInputSchema = z
  .string({ invalid_type_error: "Message for host must be text." })
  .trim()
  .max(
    MAX_GUEST_NOTE_LENGTH,
    `Message for host must be at most ${MAX_GUEST_NOTE_LENGTH} characters.`,
  )
  .refine(noNullByte, "Message for host contains invalid characters.")
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null);

export const createBookingInputSchema = z
  .object({
    listing_id: z.string().uuid("Invalid listing identifier."),
    check_in: isoDateStringSchema,
    check_out: isoDateStringSchema,
    guests_count: z
      .number({
        required_error: "Guest count is required.",
        invalid_type_error: "Guest count must be a number.",
      })
      .int("Guest count must be a whole number.")
      .min(1, "Guest count must be at least 1.")
      .max(
        MAX_SEARCH_GUESTS,
        `Guest count must be at most ${MAX_SEARCH_GUESTS}.`,
      ),
    guest_note: guestNoteInputSchema,
  })
  .superRefine((data, ctx) => {
    if (!isValidIsoDate(data.check_in) || !isValidIsoDate(data.check_out)) {
      return;
    }

    const nights = calculateStayNights(data.check_in, data.check_out);
    if (nights === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["check_out"],
        message: "Check-out date must be after check-in date.",
      });
      return;
    }

    if (nights > MAX_STAY_NIGHTS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["check_out"],
        message: `Stay length cannot exceed ${MAX_STAY_NIGHTS} nights.`,
      });
    }
  });

export type BookingApiResult<T> = AuthApiResult<T>;
export type BookingRequestOptions = AuthRequestOptions;

export interface GuestTripsRequestOptions extends BookingRequestOptions {
  status?: BookingStatus;
  group?: BookingStatusGroup;
}

function buildBookingListQuery(params?: {
  status?: BookingStatus;
  group?: BookingStatusGroup;
}): string {
  if (!params) {
    return "";
  }

  const searchParams = new URLSearchParams();
  if (params.status) {
    searchParams.set("status", params.status);
  }
  if (params.group) {
    searchParams.set("group", params.group);
  }

  const query = searchParams.toString();
  return query.length > 0 ? `?${query}` : "";
}

export function formatUtcDateTime(isoTimestamp: string): string {
  const trimmed = isoTimestamp.trim();
  if (trimmed.length === 0) {
    throw new RangeError("Invalid ISO timestamp: empty string.");
  }

  const parsedDate = new Date(trimmed);
  if (Number.isNaN(parsedDate.getTime())) {
    throw new RangeError(`Invalid ISO timestamp: ${isoTimestamp}`);
  }

  // Format hours and minutes directly from UTC getters to avoid ICU 24:xx midnight quirks.
  const datePart = UTC_DATE_FORMATTER.format(parsedDate);
  const hours = String(parsedDate.getUTCHours()).padStart(2, "0");
  const minutes = String(parsedDate.getUTCMinutes()).padStart(2, "0");
  return `${datePart}, ${hours}:${minutes} UTC`;
}

export function extractUnavailableDates(
  details?: Record<string, unknown>,
): string[] {
  if (!details || !Array.isArray(details.unavailable_dates)) {
    return [];
  }

  const dates: string[] = [];
  const seen = new Set<string>();
  for (const entry of details.unavailable_dates) {
    if (typeof entry === "string") {
      const trimmed = entry.trim();
      if (isValidIsoDate(trimmed) && !seen.has(trimmed)) {
        seen.add(trimmed);
        dates.push(trimmed);
      }
    }
  }
  return dates;
}

async function parseBookingResponse<T>(
  response: Response,
  responseSchema: z.ZodType<T>,
): Promise<BookingApiResult<T>> {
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

async function requestBookingJson<T>(
  path: string,
  method: "GET" | "POST",
  responseSchema: z.ZodType<T>,
  body: unknown,
  options: BookingRequestOptions = {},
): Promise<BookingApiResult<T>> {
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

  return parseBookingResponse(response, responseSchema);
}

export function createBookingRequest(
  input: CreateBookingInput,
  options?: BookingRequestOptions,
): Promise<BookingApiResult<BookingRequestResponse>> {
  return requestBookingJson(
    "/api/v1/bookings",
    "POST",
    bookingRequestResponseSchema,
    input,
    options,
  );
}

export function fetchGuestTrips(
  options?: GuestTripsRequestOptions,
): Promise<BookingApiResult<GuestTripsResponse>> {
  const query = buildBookingListQuery(options);

  return requestBookingJson(
    `/api/v1/bookings/trips${query}`,
    "GET",
    guestTripsResponseSchema,
    undefined,
    options,
  );
}

export function findOverlappingPendingBookingIds(
  bookings: readonly HostBookingDetail[],
): Set<string> {
  const overlappingIds = new Set<string>();
  const pendingByListing = new Map<string, HostBookingDetail[]>();

  for (const booking of bookings) {
    if (booking.status !== "pending") {
      continue;
    }

    const group = pendingByListing.get(booking.listing_id);
    if (group) {
      group.push(booking);
    } else {
      pendingByListing.set(booking.listing_id, [booking]);
    }
  }

  for (const group of pendingByListing.values()) {
    for (let i = 0; i < group.length; i += 1) {
      const a = group[i];
      if (!a) {
        continue;
      }
      for (let j = i + 1; j < group.length; j += 1) {
        const b = group[j];
        if (!b || a.id === b.id) {
          continue;
        }
        // Half-open [check_in, check_out) overlap allows same-day checkout and check-in.
        if (a.check_in < b.check_out && b.check_in < a.check_out) {
          overlappingIds.add(a.id);
          overlappingIds.add(b.id);
        }
      }
    }
  }

  return overlappingIds;
}

export function fetchGuestBookingDetail(
  bookingId: string,
  options?: BookingRequestOptions,
): Promise<BookingApiResult<BookingRequestResponse>> {
  return requestBookingJson(
    `/api/v1/bookings/${encodeURIComponent(bookingId)}`,
    "GET",
    bookingRequestResponseSchema,
    undefined,
    options,
  );
}

export function fetchGuestBookingCancelPreview(
  bookingId: string,
  options?: BookingRequestOptions,
): Promise<BookingApiResult<CancelBookingPreviewResponse>> {
  return requestBookingJson(
    `/api/v1/bookings/${encodeURIComponent(bookingId)}/cancel-preview`,
    "GET",
    cancelBookingPreviewResponseSchema,
    undefined,
    options,
  );
}

export function cancelGuestBooking(
  bookingId: string,
  input?: GuestCancelBookingInput,
  options?: BookingRequestOptions,
): Promise<BookingApiResult<BookingRequestResponse>> {
  return requestBookingJson(
    `/api/v1/bookings/${encodeURIComponent(bookingId)}/cancel`,
    "POST",
    bookingRequestResponseSchema,
    input,
    options,
  );
}

export function fetchHostBookings(
  params?: { status?: BookingStatus; group?: BookingStatusGroup },
  options?: BookingRequestOptions,
): Promise<BookingApiResult<HostBookingsResponse>> {
  const query = buildBookingListQuery(params);

  return requestBookingJson(
    `/api/v1/host/bookings${query}`,
    "GET",
    hostBookingsResponseSchema,
    undefined,
    options,
  );
}

export function fetchHostBookingDetail(
  bookingId: string,
  options?: BookingRequestOptions,
): Promise<BookingApiResult<HostBookingResponse>> {
  return requestBookingJson(
    `/api/v1/host/bookings/${encodeURIComponent(bookingId)}`,
    "GET",
    hostBookingResponseSchema,
    undefined,
    options,
  );
}

export function confirmHostBooking(
  bookingId: string,
  options?: BookingRequestOptions,
): Promise<BookingApiResult<ConfirmHostBookingResponse>> {
  return requestBookingJson(
    `/api/v1/host/bookings/${encodeURIComponent(bookingId)}/confirm`,
    "POST",
    confirmHostBookingResponseSchema,
    undefined,
    options,
  );
}

export function declineHostBooking(
  bookingId: string,
  input?: DeclineHostBookingInput,
  options?: BookingRequestOptions,
): Promise<BookingApiResult<HostBookingResponse>> {
  return requestBookingJson(
    `/api/v1/host/bookings/${encodeURIComponent(bookingId)}/decline`,
    "POST",
    hostBookingResponseSchema,
    input,
    options,
  );
}

export function cancelHostBooking(
  bookingId: string,
  input: HostCancelBookingInput,
  options?: BookingRequestOptions,
): Promise<BookingApiResult<HostBookingResponse>> {
  return requestBookingJson(
    `/api/v1/host/bookings/${encodeURIComponent(bookingId)}/cancel`,
    "POST",
    hostBookingResponseSchema,
    input,
    options,
  );
}
