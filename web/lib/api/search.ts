import { z } from "zod";
import { extractFieldErrors } from "@/lib/api/auth";
import {
  formatCalendarMonthHeading,
  getCurrentUtcMonth,
  isValidCalendarMonth,
  isValidIsoDate,
  shiftCalendarMonth,
} from "@/lib/api/calendar";
import {
  DEFAULT_API_BASE_URL,
  apiErrorEnvelopeSchema,
  isAbortError,
  normalizeApiBaseUrl,
} from "@/lib/api/health";
import {
  CANCELLATION_POLICIES,
  LISTING_AMENITIES,
  LISTING_STATUSES,
  MAX_LISTING_PHOTOS,
  MAX_LISTING_PRICE_CENTS,
  PROPERTY_TYPES,
  listingPhotoSchema,
  parseUsdDollarsToCents,
  publicListingsResponseSchema,
  type ListingApiResult,
  type ListingRequestOptions,
} from "@/lib/api/listings";
import { reviewItemSchema } from "@/lib/api/reviews";
import type {
  CancellationPolicy,
  ListingAmenity,
  ListingQuote,
  ListingQuoteResponse,
  PropertyType,
  PublicListingCalendarMonth,
  PublicListingDetail,
  PublicListingDetailResponse,
  PublicListingHost,
  PublicListingSearchFilters,
  PublicListingSort,
  PublicListingsResponse,
  QuoteReasonCode,
  QuoteValidationReason,
} from "@/types/api";

export {
  formatCalendarMonthHeading,
  getCurrentUtcMonth,
  isValidCalendarMonth,
  isValidIsoDate,
  parseUsdDollarsToCents,
  shiftCalendarMonth,
};

export const PUBLIC_LISTING_SORTS = [
  "newest",
  "price_asc",
  "price_desc",
  "rating_desc",
] as const;

export const PUBLIC_LISTING_SORT_LABELS: Readonly<
  Record<PublicListingSort, string>
> = {
  newest: "Newest",
  price_asc: "Price: Low to High",
  price_desc: "Price: High to Low",
  rating_desc: "Top rated",
};

export const CANCELLATION_POLICY_DESCRIPTIONS: Readonly<
  Record<CancellationPolicy, string>
> = {
  flexible:
    "Free cancellation up to 24 hours before check-in (UTC); late cancellation is 100% of the first night.",
  moderate:
    "Free cancellation up to 5 days before check-in (UTC); late cancellation is 50% of the total stay.",
  strict:
    "Free cancellation within 48 hours of booking and at least 14 days before check-in (UTC); otherwise 100% of the total stay.",
};

export const QUOTE_REASON_CODES = [
  "DATES_UNAVAILABLE",
  "BELOW_MIN_NIGHTS",
  "EXCEEDS_MAX_GUESTS",
] as const;

export const MAX_STAY_NIGHTS = 365;
export const MAX_SEARCH_QUERY_LENGTH = 100;
export const MAX_SEARCH_GUESTS = 50;

export type PublicCalendarDayStatus = "available" | "unavailable";

export interface PublicCalendarDay {
  date: string;
  status: PublicCalendarDayStatus;
}

const MS_PER_UTC_DAY = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CALENDAR_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const STRICT_NON_NEGATIVE_INT_RE = /^\d+$/;

const PROPERTY_TYPE_SET: ReadonlySet<string> = new Set(PROPERTY_TYPES);
const LISTING_AMENITY_SET: ReadonlySet<string> = new Set(LISTING_AMENITIES);
const PUBLIC_LISTING_SORT_SET: ReadonlySet<string> = new Set(
  PUBLIC_LISTING_SORTS,
);

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

const isoDateStringSchema = z
  .string()
  .refine(isValidIsoDate, "Date must be a valid YYYY-MM-DD calendar date.");

const calendarMonthStringSchema = z
  .string()
  .refine(
    isValidCalendarMonth,
    "Month must be a valid YYYY-MM calendar month.",
  );

export const publicListingSortSchema: z.ZodType<PublicListingSort> =
  z.enum(PUBLIC_LISTING_SORTS);

// Strict host summary rejects private email or phone fields if ever leaked.
export const publicListingHostSchema: z.ZodType<PublicListingHost> = z
  .object({
    id: z.string().uuid(),
    full_name: z.string().min(1).max(100),
    avatar_url: z.string().nullable(),
  })
  .strict();

// Strict detail schema allows unlocked address fields while rejecting unknown or host-private keys.
export const publicListingDetailSchema: z.ZodType<PublicListingDetail> = z
  .object({
    id: z.string().uuid(),
    host_id: z.string().uuid(),
    title: z.string().min(5).max(120),
    description: z.string().max(4000),
    property_type: z.enum(PROPERTY_TYPES),
    city: z.string().min(1).max(100),
    neighborhood: z.string().min(1).max(100),
    house_rules: z.string().max(1000).nullable(),
    max_guests: z.number().int().min(1).max(MAX_SEARCH_GUESTS),
    bedrooms: z.number().int().min(0).max(50),
    beds: z.number().int().min(1).max(100),
    bathrooms: z
      .number()
      .finite()
      .min(0.5)
      .max(50)
      .refine((value) => Number.isInteger(value * 2)),
    amenities: z.array(z.enum(LISTING_AMENITIES)),
    nightly_price_cents: z
      .number()
      .int()
      .min(1)
      .max(MAX_LISTING_PRICE_CENTS),
    cleaning_fee_cents: z.number().int().min(0).max(MAX_LISTING_PRICE_CENTS),
    min_nights: z.number().int().min(1).max(MAX_STAY_NIGHTS),
    cancellation_policy: z.enum(CANCELLATION_POLICIES),
    status: z.enum(LISTING_STATUSES),
    avg_rating: z.number().min(1).max(5).nullable(),
    review_count: z.number().int().min(0),
    is_favorited: z.boolean(),
    photos: z.array(listingPhotoSchema).min(1).max(MAX_LISTING_PHOTOS),
    created_at: z.string().datetime(),
    updated_at: z.string().datetime(),
    host: publicListingHostSchema,
    full_address: z.string().min(1).max(300).optional(),
    check_in_instructions: z.string().max(1000).nullable().optional(),
  })
  .strict();

export const publicListingCalendarMonthSchema: z.ZodType<PublicListingCalendarMonth> =
  z
    .object({
      month: calendarMonthStringSchema,
      unavailable_dates: z.array(isoDateStringSchema),
    })
    .strict();

export const publicListingDetailResponseSchema: z.ZodType<PublicListingDetailResponse> =
  z
    .object({
      listing: publicListingDetailSchema,
      calendar: publicListingCalendarMonthSchema,
      reviews: z.array(reviewItemSchema),
    })
    .strict();

export const quoteReasonCodeSchema: z.ZodType<QuoteReasonCode> =
  z.enum(QUOTE_REASON_CODES);

export const quoteValidationReasonSchema: z.ZodType<QuoteValidationReason> = z
  .object({
    code: quoteReasonCodeSchema,
    message: z.string().min(1),
  })
  .strict();

export const listingQuoteSchema: z.ZodType<ListingQuote> = z
  .object({
    listing_id: z.string().uuid(),
    check_in: isoDateStringSchema,
    check_out: isoDateStringSchema,
    guests: z.number().int().min(1).max(MAX_SEARCH_GUESTS),
    nights: z.number().int().min(1).max(MAX_STAY_NIGHTS),
    nightly_price_cents: z
      .number()
      .int()
      .min(1)
      .max(MAX_LISTING_PRICE_CENTS),
    subtotal_cents: z.number().int().min(1),
    cleaning_fee_cents: z.number().int().min(0).max(MAX_LISTING_PRICE_CENTS),
    total_price_cents: z.number().int().min(1),
    available: z.boolean(),
    unavailable_dates: z.array(isoDateStringSchema),
    reasons: z.array(quoteValidationReasonSchema),
  })
  .strict();

export const listingQuoteResponseSchema: z.ZodType<ListingQuoteResponse> = z
  .object({
    quote: listingQuoteSchema,
  })
  .strict();

function parseUtcDateMs(isoDate: string): number | null {
  if (!isValidIsoDate(isoDate)) {
    return null;
  }

  const match = ISO_DATE_RE.exec(isoDate);
  if (!match) {
    return null;
  }

  const year = Number.parseInt(match[1] ?? "", 10);
  const month = Number.parseInt(match[2] ?? "", 10);
  const day = Number.parseInt(match[3] ?? "", 10);
  return Date.UTC(year, month - 1, day);
}

// Compute half-open stay length [checkIn, checkOut) in UTC nights.
export function calculateStayNights(
  checkIn: string,
  checkOut: string,
): number | null {
  const startMs = parseUtcDateMs(checkIn.trim());
  const endMs = parseUtcDateMs(checkOut.trim());
  if (startMs === null || endMs === null) {
    return null;
  }

  const diff = Math.round((endMs - startMs) / MS_PER_UTC_DAY);
  if (!Number.isSafeInteger(diff) || diff <= 0) {
    return null;
  }

  return diff;
}

function normalizeAmenities(
  amenities: readonly ListingAmenity[] | undefined,
): ListingAmenity[] {
  if (!amenities || amenities.length === 0) {
    return [];
  }

  const seen = new Set<ListingAmenity>();
  const deduped: ListingAmenity[] = [];
  for (const item of amenities) {
    if (LISTING_AMENITY_SET.has(item) && !seen.has(item)) {
      seen.add(item);
      deduped.push(item);
    }
  }

  return deduped;
}

export function buildPublicListingsQueryString(
  filters: PublicListingSearchFilters,
): string {
  const params = new URLSearchParams();

  if (typeof filters.q === "string") {
    const trimmed = filters.q.trim();
    if (trimmed.length > 0) {
      params.set("q", trimmed);
    }
  }

  if (typeof filters.check_in === "string") {
    const trimmed = filters.check_in.trim();
    if (trimmed.length > 0) {
      params.set("check_in", trimmed);
    }
  }

  if (typeof filters.check_out === "string") {
    const trimmed = filters.check_out.trim();
    if (trimmed.length > 0) {
      params.set("check_out", trimmed);
    }
  }

  if (
    typeof filters.guests === "number" &&
    Number.isSafeInteger(filters.guests) &&
    filters.guests > 0
  ) {
    params.set("guests", String(filters.guests));
  }

  if (
    typeof filters.min_price_cents === "number" &&
    Number.isSafeInteger(filters.min_price_cents) &&
    filters.min_price_cents >= 0
  ) {
    params.set("min_price_cents", String(filters.min_price_cents));
  }

  if (
    typeof filters.max_price_cents === "number" &&
    Number.isSafeInteger(filters.max_price_cents) &&
    filters.max_price_cents >= 0
  ) {
    params.set("max_price_cents", String(filters.max_price_cents));
  }

  if (
    typeof filters.property_type === "string" &&
    PROPERTY_TYPE_SET.has(filters.property_type)
  ) {
    params.set("property_type", filters.property_type);
  }

  const dedupedAmenities = normalizeAmenities(filters.amenities);
  if (dedupedAmenities.length > 0) {
    params.set("amenities", dedupedAmenities.join(","));
  }

  if (
    typeof filters.sort === "string" &&
    filters.sort !== "newest" &&
    PUBLIC_LISTING_SORT_SET.has(filters.sort)
  ) {
    params.set("sort", filters.sort);
  }

  return params.toString();
}

function getFirstParam(
  value: string | string[] | undefined,
): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.find((entry) => entry.trim().length > 0);
  }
  return undefined;
}

function parseStrictIntInRange(
  raw: string | undefined,
  min: number,
  max: number,
): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!STRICT_NON_NEGATIVE_INT_RE.test(trimmed)) {
    return undefined;
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return undefined;
  }
  return parsed;
}

// Safely parse URL/SSR query parameters while dropping malformed values instead of failing page render.
export function parseSearchFiltersFromParams(
  raw: Record<string, string | string[] | undefined>,
): PublicListingSearchFilters {
  const filters: PublicListingSearchFilters = {};

  const rawQ = getFirstParam(raw.q);
  if (rawQ !== undefined) {
    const trimmedQ = rawQ.trim();
    if (
      trimmedQ.length > 0 &&
      trimmedQ.length <= MAX_SEARCH_QUERY_LENGTH &&
      !trimmedQ.includes("\0")
    ) {
      filters.q = trimmedQ;
    }
  }

  const rawCheckIn = getFirstParam(raw.check_in)?.trim();
  const rawCheckOut = getFirstParam(raw.check_out)?.trim();
  if (rawCheckIn && rawCheckOut) {
    const nights = calculateStayNights(rawCheckIn, rawCheckOut);
    if (nights !== null && nights <= MAX_STAY_NIGHTS) {
      filters.check_in = rawCheckIn;
      filters.check_out = rawCheckOut;
    }
  }

  const guests = parseStrictIntInRange(
    getFirstParam(raw.guests),
    1,
    MAX_SEARCH_GUESTS,
  );
  if (guests !== undefined) {
    filters.guests = guests;
  }

  const minPriceCents = parseStrictIntInRange(
    getFirstParam(raw.min_price_cents),
    0,
    MAX_LISTING_PRICE_CENTS,
  );
  const maxPriceCents = parseStrictIntInRange(
    getFirstParam(raw.max_price_cents),
    0,
    MAX_LISTING_PRICE_CENTS,
  );
  if (
    minPriceCents !== undefined &&
    maxPriceCents !== undefined &&
    minPriceCents > maxPriceCents
  ) {
    // Drop inverted price bounds from tampered URLs so initial SSR stays valid.
  } else {
    if (minPriceCents !== undefined) {
      filters.min_price_cents = minPriceCents;
    }
    if (maxPriceCents !== undefined) {
      filters.max_price_cents = maxPriceCents;
    }
  }

  const rawPropertyType = getFirstParam(raw.property_type)?.trim();
  if (rawPropertyType && PROPERTY_TYPE_SET.has(rawPropertyType)) {
    filters.property_type = rawPropertyType as PropertyType;
  }

  const rawAmenities = raw.amenities;
  if (rawAmenities !== undefined) {
    const segments =
      typeof rawAmenities === "string" ? [rawAmenities] : rawAmenities;
    const seen = new Set<ListingAmenity>();
    const parsedAmenities: ListingAmenity[] = [];
    for (const segment of segments) {
      for (const token of segment.split(",")) {
        const trimmed = token.trim();
        if (LISTING_AMENITY_SET.has(trimmed)) {
          const amenity = trimmed as ListingAmenity;
          if (!seen.has(amenity)) {
            seen.add(amenity);
            parsedAmenities.push(amenity);
          }
        }
      }
    }
    if (parsedAmenities.length > 0) {
      filters.amenities = parsedAmenities;
    }
  }

  const rawSort = getFirstParam(raw.sort)?.trim();
  if (rawSort && PUBLIC_LISTING_SORT_SET.has(rawSort)) {
    filters.sort = rawSort as PublicListingSort;
  }

  return filters;
}

// Build a Sunday-first 7-column public availability grid containing only available/unavailable states.
export function buildPublicCalendarMonthGrid(
  month: string,
  unavailableDates: readonly string[],
): (PublicCalendarDay | null)[] {
  const match = CALENDAR_MONTH_RE.exec(month);
  if (!match) {
    throw new RangeError(`Invalid calendar month (expected YYYY-MM): ${month}`);
  }

  const yearStr = match[1] ?? "";
  const monthStr = match[2] ?? "";
  const year = Number.parseInt(yearStr, 10);
  const monthNumber = Number.parseInt(monthStr, 10);

  if (year < 100) {
    throw new RangeError(`Calendar year must be 0100 or later: ${month}`);
  }

  const firstWeekday = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const unavailableSet = new Set(unavailableDates);

  const grid: (PublicCalendarDay | null)[] = [];
  for (let leading = 0; leading < firstWeekday; leading += 1) {
    grid.push(null);
  }

  for (let dayOfMonth = 1; dayOfMonth <= daysInMonth; dayOfMonth += 1) {
    const isoDate = `${yearStr}-${monthStr}-${String(dayOfMonth).padStart(2, "0")}`;
    grid.push({
      date: isoDate,
      status: unavailableSet.has(isoDate) ? "unavailable" : "available",
    });
  }

  const remainder = grid.length % 7;
  if (remainder !== 0) {
    const trailingCount = 7 - remainder;
    for (let trailing = 0; trailing < trailingCount; trailing += 1) {
      grid.push(null);
    }
  }

  return grid;
}

export function buildListingDetailHref(
  listingId: string,
  filters?: Pick<PublicListingSearchFilters, "check_in" | "check_out" | "guests">,
): string {
  const basePath = `/listings/${encodeURIComponent(listingId)}`;
  if (!filters) {
    return basePath;
  }

  const params = new URLSearchParams();
  const checkIn = filters.check_in?.trim();
  const checkOut = filters.check_out?.trim();
  if (checkIn && checkOut) {
    const nights = calculateStayNights(checkIn, checkOut);
    if (nights !== null && nights <= MAX_STAY_NIGHTS) {
      params.set("check_in", checkIn);
      params.set("check_out", checkOut);
    }
  }

  if (
    typeof filters.guests === "number" &&
    Number.isSafeInteger(filters.guests) &&
    filters.guests >= 1 &&
    filters.guests <= MAX_SEARCH_GUESTS
  ) {
    params.set("guests", String(filters.guests));
  }

  const query = params.toString();
  return query.length > 0 ? `${basePath}?${query}` : basePath;
}

async function parseSearchResponse<T>(
  response: Response,
  responseSchema: z.ZodType<T>,
): Promise<ListingApiResult<T>> {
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

async function requestSearchJson<T>(
  path: string,
  responseSchema: z.ZodType<T>,
  options: ListingRequestOptions = {},
): Promise<ListingApiResult<T>> {
  const fetchFn = options.fetchImpl ?? fetch;
  const baseUrl = normalizeApiBaseUrl(options.baseUrl ?? DEFAULT_API_BASE_URL);
  const endpoint = `${baseUrl}${path}`;

  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");

  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method: "GET",
      headers,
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

  return parseSearchResponse(response, responseSchema);
}

export function searchPublicListings(
  filters: PublicListingSearchFilters = {},
  options?: ListingRequestOptions,
): Promise<ListingApiResult<PublicListingsResponse>> {
  const query = buildPublicListingsQueryString(filters);
  const suffix = query.length > 0 ? `?${query}` : "";

  return requestSearchJson(
    `/api/v1/listings${suffix}`,
    publicListingsResponseSchema,
    options,
  );
}

export function fetchPublicListingDetail(
  listingId: string,
  month?: string,
  options?: ListingRequestOptions,
): Promise<ListingApiResult<PublicListingDetailResponse>> {
  const trimmedMonth = month?.trim();
  const query =
    trimmedMonth && trimmedMonth.length > 0
      ? `?${new URLSearchParams({ month: trimmedMonth }).toString()}`
      : "";

  return requestSearchJson(
    `/api/v1/listings/${encodeURIComponent(listingId)}${query}`,
    publicListingDetailResponseSchema,
    options,
  );
}

export function fetchListingQuote(
  listingId: string,
  params: { check_in: string; check_out: string; guests: number },
  options?: ListingRequestOptions,
): Promise<ListingApiResult<ListingQuoteResponse>> {
  const query = new URLSearchParams({
    check_in: params.check_in.trim(),
    check_out: params.check_out.trim(),
    guests: String(params.guests),
  }).toString();

  return requestSearchJson(
    `/api/v1/listings/${encodeURIComponent(listingId)}/quote?${query}`,
    listingQuoteResponseSchema,
    options,
  );
}
