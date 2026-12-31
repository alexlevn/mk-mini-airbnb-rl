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
import { resolveMediaUrl } from "@/lib/format";
import type {
  CancellationPolicy,
  CreateHostListingInput,
  HostListing,
  HostListingResponse,
  HostListingsResponse,
  HostMutableListingStatus,
  ListingAmenity,
  ListingPhoto,
  ListingPhotoCreatedResponse,
  ListingStatus,
  PropertyType,
  PublicListingSummary,
  PublicListingsResponse,
  UpdateHostListingInput,
} from "@/types/api";

export const PROPERTY_TYPES = [
  "apartment",
  "house",
  "villa",
  "studio",
  "private_room",
] as const;

export const PROPERTY_TYPE_LABELS: Readonly<Record<PropertyType, string>> = {
  apartment: "Apartment",
  house: "House",
  villa: "Villa",
  studio: "Studio",
  private_room: "Private room",
};

export const LISTING_AMENITIES = [
  "wifi",
  "kitchen",
  "ac",
  "washer",
  "parking",
  "pool",
  "workspace",
  "tv",
  "pet_friendly",
  "self_checkin",
] as const;

export const AMENITY_LABELS: Readonly<Record<ListingAmenity, string>> = {
  wifi: "Wi-Fi",
  kitchen: "Kitchen",
  ac: "Air conditioning",
  washer: "Washer",
  parking: "Parking",
  pool: "Pool",
  workspace: "Workspace",
  tv: "TV",
  pet_friendly: "Pet-friendly",
  self_checkin: "Self check-in",
};

export const CANCELLATION_POLICIES = ["flexible", "moderate", "strict"] as const;

export const CANCELLATION_POLICY_LABELS: Readonly<
  Record<CancellationPolicy, string>
> = {
  flexible: "Flexible",
  moderate: "Moderate",
  strict: "Strict",
};

export const LISTING_STATUSES = [
  "draft",
  "published",
  "unlisted",
  "suspended",
] as const;

export const HOST_MUTABLE_LISTING_STATUSES = [
  "draft",
  "published",
  "unlisted",
] as const;

export const LISTING_STATUS_LABELS: Readonly<Record<ListingStatus, string>> = {
  draft: "Draft",
  published: "Published",
  unlisted: "Unlisted",
  suspended: "Suspended",
};

export const PUBLISH_FIELD_LABELS: Readonly<Record<string, string>> = {
  title: "Title (5–120 characters)",
  description: "Description",
  property_type: "Property type",
  city: "City",
  neighborhood: "Neighborhood",
  full_address: "Full street address",
  max_guests: "Max guests (at least 1)",
  bedrooms: "Bedrooms (0 or more)",
  beds: "Beds (at least 1)",
  bathrooms: "Bathrooms (at least 0.5, in 0.5 increments)",
  nightly_price_cents: "Nightly price (greater than $0)",
  cleaning_fee_cents: "Cleaning fee ($0 or more)",
  min_nights: "Minimum nights (at least 1)",
  photos: "At least 1 listing photo",
};

export const MAX_LISTING_PHOTOS = 15;
export const MAX_LISTING_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_LISTING_PRICE_CENTS = 100_000_000;

export const ALLOWED_LISTING_PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type AllowedListingPhotoMimeType =
  (typeof ALLOWED_LISTING_PHOTO_MIME_TYPES)[number];

const NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

// Mirror backend NUL-byte guard so form validation matches PostgreSQL-safe server schemas.
const noNullByte = (value: string): boolean => !value.includes("\0");

function requiredTrimmedText(
  label: string,
  minLength: number,
  maxLength: number,
) {
  return z
    .string({ required_error: `${label} is required.` })
    .trim()
    .min(
      minLength,
      minLength === 1
        ? `${label} is required.`
        : `${label} must be at least ${minLength} characters.`,
    )
    .max(maxLength, `${label} must be at most ${maxLength} characters.`)
    .refine(noNullByte, `${label} contains invalid characters.`);
}

function allowEmptyTrimmedText(label: string, maxLength: number) {
  return z
    .string()
    .trim()
    .max(maxLength, `${label} must be at most ${maxLength} characters.`)
    .refine(noNullByte, `${label} contains invalid characters.`);
}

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

const propertyTypeSchema = z.enum(PROPERTY_TYPES, {
  errorMap: () => ({
    message:
      "Property type must be one of apartment, house, villa, studio, or private_room.",
  }),
});

const listingAmenitySchema = z.enum(LISTING_AMENITIES, {
  errorMap: () => ({ message: "Invalid amenity value." }),
});

const cancellationPolicySchema = z.enum(CANCELLATION_POLICIES, {
  errorMap: () => ({
    message: "Cancellation policy must be flexible, moderate, or strict.",
  }),
});

const listingStatusSchema = z.enum(LISTING_STATUSES);

const bathroomsSchema = z
  .number({
    required_error: "Bathrooms is required.",
    invalid_type_error: "Bathrooms must be a number.",
  })
  .finite("Bathrooms must be a finite number.")
  .min(0.5, "Bathrooms must be at least 0.5.")
  .max(50, "Bathrooms must be at most 50.")
  .refine(
    (value) => Number.isInteger(value * 2),
    "Bathrooms must be in 0.5 increments.",
  );

const amenitiesInputSchema = z
  .array(listingAmenitySchema)
  .max(50, "Too many amenities provided.")
  .transform((items) => {
    const seen = new Set<ListingAmenity>();
    const deduped: ListingAmenity[] = [];
    for (const item of items) {
      if (!seen.has(item)) {
        seen.add(item);
        deduped.push(item);
      }
    }
    return deduped;
  });

const maxGuestsSchema = z
  .number({
    required_error: "Max guests is required.",
    invalid_type_error: "Max guests must be a number.",
  })
  .int("Max guests must be a whole number.")
  .min(1, "Max guests must be at least 1.")
  .max(50, "Max guests must be at most 50.");

const bedroomsSchema = z
  .number({
    required_error: "Bedrooms is required.",
    invalid_type_error: "Bedrooms must be a number.",
  })
  .int("Bedrooms must be a whole number.")
  .min(0, "Bedrooms cannot be negative.")
  .max(50, "Bedrooms must be at most 50.");

const bedsSchema = z
  .number({
    required_error: "Beds is required.",
    invalid_type_error: "Beds must be a number.",
  })
  .int("Beds must be a whole number.")
  .min(1, "Beds must be at least 1.")
  .max(100, "Beds must be at most 100.");

const nightlyPriceCentsSchema = z
  .number({
    required_error: "Nightly price is required.",
    invalid_type_error: "Nightly price must be a number.",
  })
  .int("Nightly price must be a whole number of cents.")
  .min(0, "Nightly price cannot be negative.")
  .max(
    MAX_LISTING_PRICE_CENTS,
    `Nightly price must be at most ${MAX_LISTING_PRICE_CENTS} cents.`,
  );

const cleaningFeeCentsSchema = z
  .number({
    invalid_type_error: "Cleaning fee must be a number.",
  })
  .int("Cleaning fee must be a whole number of cents.")
  .min(0, "Cleaning fee cannot be negative.")
  .max(
    MAX_LISTING_PRICE_CENTS,
    `Cleaning fee must be at most ${MAX_LISTING_PRICE_CENTS} cents.`,
  );

const minNightsSchema = z
  .number({
    invalid_type_error: "Minimum nights must be a number.",
  })
  .int("Minimum nights must be a whole number.")
  .min(1, "Minimum nights must be at least 1.")
  .max(365, "Minimum nights must be at most 365.");

export const listingPhotoSchema: z.ZodType<ListingPhoto> = z
  .object({
    id: z.string().uuid(),
    listing_id: z.string().uuid(),
    url: z.string().min(1),
    sort_order: z.number().int().min(0),
    created_at: z.string().datetime(),
  })
  .strict();

export const hostListingSchema: z.ZodType<HostListing> = z
  .object({
    id: z.string().uuid(),
    host_id: z.string().uuid(),
    title: z.string().min(5).max(120),
    description: z.string().max(4000),
    property_type: propertyTypeSchema,
    city: z.string().min(1).max(100),
    neighborhood: z.string().min(1).max(100),
    full_address: z.string().max(250),
    check_in_instructions: z.string().max(1000).nullable(),
    house_rules: z.string().max(1000).nullable(),
    max_guests: maxGuestsSchema,
    bedrooms: bedroomsSchema,
    beds: bedsSchema,
    bathrooms: bathroomsSchema,
    amenities: z.array(listingAmenitySchema),
    nightly_price_cents: nightlyPriceCentsSchema,
    cleaning_fee_cents: cleaningFeeCentsSchema,
    min_nights: minNightsSchema,
    cancellation_policy: cancellationPolicySchema,
    status: listingStatusSchema,
    avg_rating: z.number().min(1).max(5).nullable(),
    review_count: z.number().int().min(0),
    photos: z.array(listingPhotoSchema).max(MAX_LISTING_PHOTOS),
    created_at: z.string().datetime(),
    updated_at: z.string().datetime(),
  })
  .strict();

// Strict schema guarantees private full_address and check_in_instructions are rejected if ever leaked.
export const publicListingSummarySchema: z.ZodType<PublicListingSummary> = z
  .object({
    id: z.string().uuid(),
    host_id: z.string().uuid(),
    title: z.string().min(5).max(120),
    description: z.string().max(4000),
    property_type: propertyTypeSchema,
    city: z.string().min(1).max(100),
    neighborhood: z.string().min(1).max(100),
    house_rules: z.string().max(1000).nullable(),
    max_guests: maxGuestsSchema,
    bedrooms: bedroomsSchema,
    beds: bedsSchema,
    bathrooms: bathroomsSchema,
    amenities: z.array(listingAmenitySchema),
    nightly_price_cents: z
      .number()
      .int()
      .min(1)
      .max(MAX_LISTING_PRICE_CENTS),
    cleaning_fee_cents: cleaningFeeCentsSchema,
    min_nights: minNightsSchema,
    cancellation_policy: cancellationPolicySchema,
    status: listingStatusSchema,
    avg_rating: z.number().min(1).max(5).nullable(),
    review_count: z.number().int().min(0),
    is_favorited: z.boolean(),
    photos: z.array(listingPhotoSchema).min(1).max(MAX_LISTING_PHOTOS),
    created_at: z.string().datetime(),
    updated_at: z.string().datetime(),
  })
  .strict();

export const hostListingResponseSchema: z.ZodType<HostListingResponse> = z
  .object({
    listing: hostListingSchema,
  })
  .strict();

export const hostListingsResponseSchema: z.ZodType<HostListingsResponse> = z
  .object({
    listings: z.array(hostListingSchema),
  })
  .strict();

export const listingPhotoCreatedResponseSchema: z.ZodType<ListingPhotoCreatedResponse> =
  z
    .object({
      listing: hostListingSchema,
      photo: listingPhotoSchema,
    })
    .strict();

export const publicListingsResponseSchema: z.ZodType<PublicListingsResponse> = z
  .object({
    listings: z.array(publicListingSummarySchema),
  })
  .strict();

export const createHostListingInputSchema = z.object({
  title: requiredTrimmedText("Title", 5, 120),
  description: allowEmptyTrimmedText("Description", 4000).default(""),
  property_type: propertyTypeSchema,
  city: requiredTrimmedText("City", 1, 100),
  neighborhood: requiredTrimmedText("Neighborhood", 1, 100),
  full_address: allowEmptyTrimmedText("Full street address", 250).default(""),
  check_in_instructions: optionalNullableText("Check-in instructions", 1000).default(
    null,
  ),
  house_rules: optionalNullableText("House rules", 1000).default(null),
  max_guests: maxGuestsSchema,
  bedrooms: bedroomsSchema,
  beds: bedsSchema,
  bathrooms: bathroomsSchema,
  amenities: amenitiesInputSchema.default([]),
  nightly_price_cents: nightlyPriceCentsSchema,
  cleaning_fee_cents: cleaningFeeCentsSchema.default(0),
  min_nights: minNightsSchema.default(1),
  cancellation_policy: cancellationPolicySchema.default("flexible"),
});

// Dedicated PATCH schema with no defaults so omitted fields are never silently overwritten.
export const updateHostListingInputSchema = z
  .object({
    title: requiredTrimmedText("Title", 5, 120).optional(),
    description: allowEmptyTrimmedText("Description", 4000).optional(),
    property_type: propertyTypeSchema.optional(),
    city: requiredTrimmedText("City", 1, 100).optional(),
    neighborhood: requiredTrimmedText("Neighborhood", 1, 100).optional(),
    full_address: allowEmptyTrimmedText("Full street address", 250).optional(),
    check_in_instructions: optionalNullableText("Check-in instructions", 1000),
    house_rules: optionalNullableText("House rules", 1000),
    max_guests: maxGuestsSchema.optional(),
    bedrooms: bedroomsSchema.optional(),
    beds: bedsSchema.optional(),
    bathrooms: bathroomsSchema.optional(),
    amenities: amenitiesInputSchema.optional(),
    nightly_price_cents: nightlyPriceCentsSchema.optional(),
    cleaning_fee_cents: cleaningFeeCentsSchema.optional(),
    min_nights: minNightsSchema.optional(),
    cancellation_policy: cancellationPolicySchema.optional(),
  })
  .refine(
    (data) => Object.values(data).some((value) => value !== undefined),
    {
      message: "At least one listing field must be provided.",
    },
  );

export type ListingApiResult<T> = AuthApiResult<T>;
export type ListingRequestOptions = AuthRequestOptions;

export type ListingPhotoFileValidationResult =
  | {
      ok: true;
    }
  | {
      ok: false;
      code: "MISSING_FILE" | "INVALID_FILE_TYPE" | "FILE_TOO_LARGE";
      message: string;
    };

const USD_DOLLAR_INPUT_RE = /^(\d+)(?:\.(\d{1,2}))?$/;

// Parse dollar strings using integer string splitting to avoid IEEE-754 float drift.
export function parseUsdDollarsToCents(raw: string): number | null {
  const trimmed = raw.trim();
  const match = USD_DOLLAR_INPUT_RE.exec(trimmed);
  if (!match) {
    return null;
  }

  const wholePart = match[1] ?? "";
  const fractionPart = (match[2] ?? "").padEnd(2, "0");

  const whole = Number.parseInt(wholePart, 10);
  const fraction = Number.parseInt(fractionPart, 10);
  if (
    !Number.isSafeInteger(whole) ||
    !Number.isSafeInteger(fraction) ||
    whole > Math.floor(Number.MAX_SAFE_INTEGER / 100)
  ) {
    return null;
  }

  const cents = whole * 100 + fraction;
  return Number.isSafeInteger(cents) ? cents : null;
}

// Convert integer cents into a plain dollar input string without currency symbols or grouping.
export function formatCentsForInput(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError("USD cents must be a non-negative safe integer.");
  }

  const wholeDollars = Math.trunc(cents / 100);
  const remainderCents = cents % 100;
  if (remainderCents === 0) {
    return String(wholeDollars);
  }

  return `${wholeDollars}.${String(remainderCents).padStart(2, "0")}`;
}

export function resolveListingPhotoSrc(
  url: string | null | undefined,
  apiBaseUrl: string,
): string | null {
  if (!url || url.trim().length === 0) {
    return null;
  }

  try {
    return resolveMediaUrl(url, apiBaseUrl);
  } catch {
    return null;
  }
}

function isAllowedListingPhotoMimeType(
  value: string,
): value is AllowedListingPhotoMimeType {
  return (ALLOWED_LISTING_PHOTO_MIME_TYPES as readonly string[]).includes(
    value.trim().toLowerCase(),
  );
}

export function validateListingPhotoFile(
  file: File | null | undefined,
): ListingPhotoFileValidationResult {
  if (!file) {
    return {
      ok: false,
      code: "MISSING_FILE",
      message: "Listing photo file is required.",
    };
  }

  if (file.size > MAX_LISTING_PHOTO_BYTES) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: "Image file must be at most 5 MB.",
    };
  }

  if (file.size <= 0 || !isAllowedListingPhotoMimeType(file.type)) {
    return {
      ok: false,
      code: "INVALID_FILE_TYPE",
      message: "Only JPEG, PNG, and WebP images are supported.",
    };
  }

  return { ok: true };
}

export function extractMissingPublishFields(
  details?: Record<string, unknown>,
): string[] {
  if (!details) {
    return [];
  }

  const seen = new Set<string>();
  const fields: string[] = [];

  const addField = (raw: unknown): void => {
    if (typeof raw !== "string") {
      return;
    }
    const trimmed = raw.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      fields.push(trimmed);
    }
  };

  if (Array.isArray(details.missing_fields)) {
    for (const entry of details.missing_fields) {
      addField(entry);
    }
  }

  if (fields.length === 0 && Array.isArray(details.issues)) {
    for (const issue of details.issues) {
      if (issue && typeof issue === "object" && "path" in issue) {
        addField((issue as { path?: unknown }).path);
      }
    }
  }

  return fields;
}

export function evaluateClientPublishRequirements(
  listing: HostListing,
): string[] {
  const missing: string[] = [];

  const title = listing.title.trim();
  if (title.length < 5 || title.length > 120) {
    missing.push("title");
  }

  const description = listing.description.trim();
  if (description.length < 1 || description.length > 4000) {
    missing.push("description");
  }

  if (!(PROPERTY_TYPES as readonly string[]).includes(listing.property_type)) {
    missing.push("property_type");
  }

  const city = listing.city.trim();
  if (city.length < 1 || city.length > 100) {
    missing.push("city");
  }

  const neighborhood = listing.neighborhood.trim();
  if (neighborhood.length < 1 || neighborhood.length > 100) {
    missing.push("neighborhood");
  }

  const fullAddress = listing.full_address.trim();
  if (fullAddress.length < 1 || fullAddress.length > 250) {
    missing.push("full_address");
  }

  if (
    !Number.isInteger(listing.max_guests) ||
    listing.max_guests < 1 ||
    listing.max_guests > 50
  ) {
    missing.push("max_guests");
  }

  if (
    !Number.isInteger(listing.bedrooms) ||
    listing.bedrooms < 0 ||
    listing.bedrooms > 50
  ) {
    missing.push("bedrooms");
  }

  if (
    !Number.isInteger(listing.beds) ||
    listing.beds < 1 ||
    listing.beds > 100
  ) {
    missing.push("beds");
  }

  if (
    !Number.isFinite(listing.bathrooms) ||
    listing.bathrooms < 0.5 ||
    listing.bathrooms > 50 ||
    !Number.isInteger(listing.bathrooms * 2)
  ) {
    missing.push("bathrooms");
  }

  if (
    !Number.isInteger(listing.nightly_price_cents) ||
    listing.nightly_price_cents <= 0 ||
    listing.nightly_price_cents > MAX_LISTING_PRICE_CENTS
  ) {
    missing.push("nightly_price_cents");
  }

  if (
    !Number.isInteger(listing.cleaning_fee_cents) ||
    listing.cleaning_fee_cents < 0 ||
    listing.cleaning_fee_cents > MAX_LISTING_PRICE_CENTS
  ) {
    missing.push("cleaning_fee_cents");
  }

  if (
    !Number.isInteger(listing.min_nights) ||
    listing.min_nights < 1 ||
    listing.min_nights > 365
  ) {
    missing.push("min_nights");
  }

  if (listing.photos.length < 1) {
    missing.push("photos");
  }

  return missing;
}

async function parseListingResponse<T>(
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

async function requestListingJson<T>(
  path: string,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  responseSchema: z.ZodType<T>,
  body: unknown,
  options: ListingRequestOptions = {},
): Promise<ListingApiResult<T>> {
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

  return parseListingResponse(response, responseSchema);
}

export function fetchHostListings(
  options?: ListingRequestOptions,
): Promise<ListingApiResult<HostListingsResponse>> {
  return requestListingJson(
    "/api/v1/host/listings",
    "GET",
    hostListingsResponseSchema,
    undefined,
    options,
  );
}

export function fetchHostListing(
  listingId: string,
  options?: ListingRequestOptions,
): Promise<ListingApiResult<HostListingResponse>> {
  return requestListingJson(
    `/api/v1/host/listings/${encodeURIComponent(listingId)}`,
    "GET",
    hostListingResponseSchema,
    undefined,
    options,
  );
}

export function createHostListing(
  input: CreateHostListingInput,
  options?: ListingRequestOptions,
): Promise<ListingApiResult<HostListingResponse>> {
  return requestListingJson(
    "/api/v1/host/listings",
    "POST",
    hostListingResponseSchema,
    input,
    options,
  );
}

export function updateHostListing(
  listingId: string,
  input: UpdateHostListingInput,
  options?: ListingRequestOptions,
): Promise<ListingApiResult<HostListingResponse>> {
  return requestListingJson(
    `/api/v1/host/listings/${encodeURIComponent(listingId)}`,
    "PATCH",
    hostListingResponseSchema,
    input,
    options,
  );
}

export function updateHostListingStatus(
  listingId: string,
  status: HostMutableListingStatus,
  options?: ListingRequestOptions,
): Promise<ListingApiResult<HostListingResponse>> {
  return requestListingJson(
    `/api/v1/host/listings/${encodeURIComponent(listingId)}/status`,
    "PATCH",
    hostListingResponseSchema,
    { status },
    options,
  );
}

export async function uploadListingPhoto(
  listingId: string,
  file: File,
  options: ListingRequestOptions = {},
): Promise<ListingApiResult<ListingPhotoCreatedResponse>> {
  const fetchFn = options.fetchImpl ?? fetch;
  const baseUrl = normalizeApiBaseUrl(options.baseUrl ?? DEFAULT_API_BASE_URL);
  const endpoint = `${baseUrl}/api/v1/host/listings/${encodeURIComponent(listingId)}/photos`;

  const formData = new FormData();
  formData.append("photo", file);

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

  return parseListingResponse(response, listingPhotoCreatedResponseSchema);
}

export function reorderListingPhotos(
  listingId: string,
  photoIds: string[],
  options?: ListingRequestOptions,
): Promise<ListingApiResult<HostListingResponse>> {
  return requestListingJson(
    `/api/v1/host/listings/${encodeURIComponent(listingId)}/photos/order`,
    "PUT",
    hostListingResponseSchema,
    { photo_ids: photoIds },
    options,
  );
}

export function setListingCoverPhoto(
  listingId: string,
  photoId: string,
  options?: ListingRequestOptions,
): Promise<ListingApiResult<HostListingResponse>> {
  return requestListingJson(
    `/api/v1/host/listings/${encodeURIComponent(listingId)}/photos/${encodeURIComponent(photoId)}/cover`,
    "PATCH",
    hostListingResponseSchema,
    undefined,
    options,
  );
}

export function deleteListingPhoto(
  listingId: string,
  photoId: string,
  options?: ListingRequestOptions,
): Promise<ListingApiResult<HostListingResponse>> {
  return requestListingJson(
    `/api/v1/host/listings/${encodeURIComponent(listingId)}/photos/${encodeURIComponent(photoId)}`,
    "DELETE",
    hostListingResponseSchema,
    undefined,
    options,
  );
}

export function fetchPublicListings(
  options?: ListingRequestOptions,
): Promise<ListingApiResult<PublicListingsResponse>> {
  return requestListingJson(
    "/api/v1/listings",
    "GET",
    publicListingsResponseSchema,
    undefined,
    options,
  );
}
