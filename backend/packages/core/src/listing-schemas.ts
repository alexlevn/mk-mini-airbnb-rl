import { z } from "zod";

export const PROPERTY_TYPES = [
  "apartment",
  "house",
  "villa",
  "studio",
  "private_room",
] as const;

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

export const CANCELLATION_POLICIES = ["flexible", "moderate", "strict"] as const;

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

export const MAX_LISTING_PHOTOS = 15;
export const MAX_LISTING_PRICE_CENTS = 100_000_000;

export type PropertyType = (typeof PROPERTY_TYPES)[number];
export type ListingAmenity = (typeof LISTING_AMENITIES)[number];
export type CancellationPolicy = (typeof CANCELLATION_POLICIES)[number];
export type ListingStatus = (typeof LISTING_STATUSES)[number];
export type HostMutableListingStatus = (typeof HOST_MUTABLE_LISTING_STATUSES)[number];

// Reject NUL bytes early so PostgreSQL text columns never throw a 500 on malformed input.
const noNullByte = (value: string): boolean => !value.includes("\0");

function requiredTrimmedText(label: string, minLength: number, maxLength: number) {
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

function nullableTrimmedText(label: string, maxLength: number) {
  return z
    .string()
    .trim()
    .max(maxLength, `${label} must be at most ${maxLength} characters.`)
    .refine(noNullByte, `${label} contains invalid characters.`)
    .transform((value) => (value.length === 0 ? null : value))
    .nullable();
}

export const listingIdParamSchema = z.string().uuid("Invalid listing identifier.");
export const photoIdParamSchema = z.string().uuid("Invalid photo identifier.");

export const bathroomsSchema = z
  .number({
    required_error: "Bathrooms is required.",
    invalid_type_error: "Bathrooms must be a number.",
  })
  .finite("Bathrooms must be a finite number.")
  .min(0.5, "Bathrooms must be at least 0.5.")
  .max(50, "Bathrooms must be at most 50.")
  .refine((value) => Number.isInteger(value * 2), "Bathrooms must be in 0.5 increments.");

export const amenitiesSchema = z
  .array(
    z.enum(LISTING_AMENITIES, {
      errorMap: () => ({ message: "Invalid amenity value." }),
    }),
  )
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

const propertyTypeSchema = z.enum(PROPERTY_TYPES, {
  errorMap: () => ({
    message:
      "Property type must be one of apartment, house, villa, studio, or private_room.",
  }),
});

const cancellationPolicySchema = z.enum(CANCELLATION_POLICIES, {
  errorMap: () => ({
    message: "Cancellation policy must be flexible, moderate, or strict.",
  }),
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

export const createHostListingSchema = z.object({
  title: requiredTrimmedText("Title", 5, 120),
  description: allowEmptyTrimmedText("Description", 4000).default(""),
  property_type: propertyTypeSchema,
  city: requiredTrimmedText("City", 1, 100),
  neighborhood: requiredTrimmedText("Neighborhood", 1, 100),
  full_address: allowEmptyTrimmedText("Full street address", 250).default(""),
  check_in_instructions: nullableTrimmedText("Check-in instructions", 1000).default(null),
  house_rules: nullableTrimmedText("House rules", 1000).default(null),
  max_guests: maxGuestsSchema,
  bedrooms: bedroomsSchema,
  beds: bedsSchema,
  bathrooms: bathroomsSchema,
  amenities: amenitiesSchema.default([]),
  nightly_price_cents: nightlyPriceCentsSchema,
  cleaning_fee_cents: cleaningFeeCentsSchema.default(0),
  min_nights: minNightsSchema.default(1),
  cancellation_policy: cancellationPolicySchema.default("flexible"),
});

// Dedicated PATCH schema with no defaults so omitted fields are never silently overwritten.
export const updateHostListingSchema = z
  .object({
    title: requiredTrimmedText("Title", 5, 120).optional(),
    description: allowEmptyTrimmedText("Description", 4000).optional(),
    property_type: propertyTypeSchema.optional(),
    city: requiredTrimmedText("City", 1, 100).optional(),
    neighborhood: requiredTrimmedText("Neighborhood", 1, 100).optional(),
    full_address: allowEmptyTrimmedText("Full street address", 250).optional(),
    check_in_instructions: nullableTrimmedText("Check-in instructions", 1000).optional(),
    house_rules: nullableTrimmedText("House rules", 1000).optional(),
    max_guests: maxGuestsSchema.optional(),
    bedrooms: bedroomsSchema.optional(),
    beds: bedsSchema.optional(),
    bathrooms: bathroomsSchema.optional(),
    amenities: amenitiesSchema.optional(),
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

export const updateListingStatusSchema = z.object({
  status: z.enum(HOST_MUTABLE_LISTING_STATUSES, {
    errorMap: () => ({
      message: "Status must be one of draft, published, or unlisted.",
    }),
  }),
});

export const reorderListingPhotosSchema = z.object({
  photo_ids: z
    .array(photoIdParamSchema)
    .min(1, "At least one photo ID is required.")
    .max(MAX_LISTING_PHOTOS, `At most ${MAX_LISTING_PHOTOS} photo IDs are allowed.`)
    .refine((ids) => new Set(ids).size === ids.length, "Photo IDs must be unique."),
});

export type CreateHostListingInput = z.infer<typeof createHostListingSchema>;
export type UpdateHostListingInput = z.infer<typeof updateHostListingSchema>;
export type UpdateListingStatusInput = z.infer<typeof updateListingStatusSchema>;
export type ReorderListingPhotosInput = z.infer<typeof reorderListingPhotosSchema>;

export interface PublishCandidate {
  readonly title: string;
  readonly description: string;
  readonly propertyType: string;
  readonly city: string;
  readonly neighborhood: string;
  readonly fullAddress: string;
  readonly maxGuests: number;
  readonly bedrooms: number;
  readonly beds: number;
  readonly bathrooms: number;
  readonly nightlyPriceCents: number;
  readonly cleaningFeeCents: number;
  readonly minNights: number;
}

export interface PublishRequirementIssue {
  readonly path: string;
  readonly message: string;
}

export interface PublishRequirementsResult {
  readonly ok: boolean;
  readonly missingFields: string[];
  readonly issues: PublishRequirementIssue[];
}

export function evaluatePublishRequirements(
  candidate: PublishCandidate,
  photoCount: number,
): PublishRequirementsResult {
  const missingFields: string[] = [];
  const issues: PublishRequirementIssue[] = [];

  const recordIssue = (field: string, message: string): void => {
    missingFields.push(field);
    issues.push({ path: field, message });
  };

  const title = candidate.title.trim();
  if (title.length < 5 || title.length > 120) {
    recordIssue("title", "Title must be between 5 and 120 characters.");
  }

  const description = candidate.description.trim();
  if (description.length < 1 || description.length > 4000) {
    recordIssue(
      "description",
      description.length === 0
        ? "Description is required before publishing."
        : "Description must be at most 4000 characters.",
    );
  }

  if (!(PROPERTY_TYPES as readonly string[]).includes(candidate.propertyType)) {
    recordIssue("property_type", "Property type must be a valid option.");
  }

  const city = candidate.city.trim();
  if (city.length < 1 || city.length > 100) {
    recordIssue("city", "City must be between 1 and 100 characters.");
  }

  const neighborhood = candidate.neighborhood.trim();
  if (neighborhood.length < 1 || neighborhood.length > 100) {
    recordIssue("neighborhood", "Neighborhood must be between 1 and 100 characters.");
  }

  const fullAddress = candidate.fullAddress.trim();
  if (fullAddress.length < 1 || fullAddress.length > 250) {
    recordIssue(
      "full_address",
      fullAddress.length === 0
        ? "Full street address is required before publishing."
        : "Full street address must be at most 250 characters.",
    );
  }

  if (
    !Number.isInteger(candidate.maxGuests) ||
    candidate.maxGuests < 1 ||
    candidate.maxGuests > 50
  ) {
    recordIssue("max_guests", "Max guests must be an integer between 1 and 50.");
  }

  if (
    !Number.isInteger(candidate.bedrooms) ||
    candidate.bedrooms < 0 ||
    candidate.bedrooms > 50
  ) {
    recordIssue("bedrooms", "Bedrooms must be an integer between 0 and 50.");
  }

  if (
    !Number.isInteger(candidate.beds) ||
    candidate.beds < 1 ||
    candidate.beds > 100
  ) {
    recordIssue("beds", "Beds must be an integer between 1 and 100.");
  }

  if (
    !Number.isFinite(candidate.bathrooms) ||
    candidate.bathrooms < 0.5 ||
    candidate.bathrooms > 50 ||
    !Number.isInteger(candidate.bathrooms * 2)
  ) {
    recordIssue("bathrooms", "Bathrooms must be at least 0.5 in 0.5 increments.");
  }

  if (
    !Number.isInteger(candidate.nightlyPriceCents) ||
    candidate.nightlyPriceCents <= 0 ||
    candidate.nightlyPriceCents > MAX_LISTING_PRICE_CENTS
  ) {
    recordIssue("nightly_price_cents", "Nightly price must be greater than $0.");
  }

  if (
    !Number.isInteger(candidate.cleaningFeeCents) ||
    candidate.cleaningFeeCents < 0 ||
    candidate.cleaningFeeCents > MAX_LISTING_PRICE_CENTS
  ) {
    recordIssue("cleaning_fee_cents", "Cleaning fee must be $0 or greater.");
  }

  if (
    !Number.isInteger(candidate.minNights) ||
    candidate.minNights < 1 ||
    candidate.minNights > 365
  ) {
    recordIssue("min_nights", "Minimum nights must be an integer between 1 and 365.");
  }

  if (!Number.isInteger(photoCount) || photoCount < 1) {
    recordIssue("photos", "At least one listing photo is required before publishing.");
  }

  return {
    ok: issues.length === 0,
    missingFields,
    issues,
  };
}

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
