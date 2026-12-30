import { z } from "zod";
import {
  calendarMonthStringSchema,
  formatUtcDate,
  isValidIsoDate,
  isoDateStringSchema,
} from "./calendar-schemas.js";
import { diffNights, parseIsoDate } from "./format.js";
import {
  LISTING_AMENITIES,
  MAX_LISTING_PRICE_CENTS,
  PROPERTY_TYPES,
  type ListingAmenity,
} from "./listing-schemas.js";

export const PUBLIC_LISTING_SORTS = [
  "newest",
  "price_asc",
  "price_desc",
  "rating_desc",
] as const;

export type PublicListingSort = (typeof PUBLIC_LISTING_SORTS)[number];

export const QUOTE_REASON_CODES = [
  "DATES_UNAVAILABLE",
  "BELOW_MIN_NIGHTS",
  "EXCEEDS_MAX_GUESTS",
] as const;

export type QuoteReasonCode = (typeof QUOTE_REASON_CODES)[number];

export const MAX_STAY_NIGHTS = 365;
export const MAX_SEARCH_QUERY_LENGTH = 100;
export const MAX_SEARCH_GUESTS = 50;

const MAX_AMENITY_QUERY_TOKENS = 50;
const MAX_AMENITIES_QUERY_LENGTH = 500;
const MS_PER_UTC_DAY = 86_400_000;
const STRICT_INT_RE = /^-?\d+$/;
const LISTING_AMENITY_SET: ReadonlySet<string> = new Set(LISTING_AMENITIES);

// Reject NUL bytes early so PostgreSQL text/ILIKE queries never throw a 500 on malformed input.
const noNullByte = (value: string): boolean => !value.includes("\0");

export interface QuoteValidationReason {
  readonly code: QuoteReasonCode;
  readonly message: string;
}

export interface StayQuoteInput {
  readonly listingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests: number;
  readonly nightlyPriceCents: number;
  readonly cleaningFeeCents: number;
  readonly minNights: number;
  readonly maxGuests: number;
  readonly unavailableDates: Iterable<string>;
}

export interface StayQuoteResult {
  readonly listingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests: number;
  readonly nights: number;
  readonly nightlyPriceCents: number;
  readonly subtotalCents: number;
  readonly cleaningFeeCents: number;
  readonly totalPriceCents: number;
  readonly available: boolean;
  readonly unavailableDates: string[];
  readonly reasons: QuoteValidationReason[];
}

export type ParseAmenitiesQueryResult =
  | { readonly ok: true; readonly amenities: ListingAmenity[] | undefined }
  | { readonly ok: false; readonly invalidValues: string[]; readonly message: string };

// Expand half-open stay interval [checkIn, checkOut) into occupied UTC nights.
export function expandHalfOpenNights(checkIn: string, checkOut: string): string[] {
  const nights = diffNights(checkIn, checkOut);
  if (nights > MAX_STAY_NIGHTS) {
    throw new RangeError(`Stay length cannot exceed ${MAX_STAY_NIGHTS} nights.`);
  }

  const startMs = parseIsoDate(checkIn).getTime();
  const dates: string[] = [];
  for (let offset = 0; offset < nights; offset += 1) {
    dates.push(formatUtcDate(new Date(startMs + offset * MS_PER_UTC_DAY)));
  }

  return dates;
}

// Last occupied night in half-open [checkIn, checkOut) is always checkOut - 1 UTC day.
export function getLastStayNight(checkIn: string, checkOut: string): string {
  const nights = diffNights(checkIn, checkOut);
  if (nights > MAX_STAY_NIGHTS) {
    throw new RangeError(`Stay length cannot exceed ${MAX_STAY_NIGHTS} nights.`);
  }

  const checkOutMs = parseIsoDate(checkOut).getTime();
  return formatUtcDate(new Date(checkOutMs - MS_PER_UTC_DAY));
}

// Escape LIKE/ILIKE wildcards for SQL `ILIKE $1 ESCAPE '\'`.
export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function calculateStayQuote(input: StayQuoteInput): StayQuoteResult {
  const nights = diffNights(input.checkIn, input.checkOut);
  if (nights > MAX_STAY_NIGHTS) {
    throw new RangeError(`Stay length cannot exceed ${MAX_STAY_NIGHTS} nights.`);
  }

  if (!Number.isSafeInteger(input.guests) || input.guests < 1) {
    throw new RangeError("Guests must be a positive safe integer.");
  }
  if (!Number.isSafeInteger(input.nightlyPriceCents) || input.nightlyPriceCents <= 0) {
    throw new RangeError("Nightly price cents must be a positive safe integer.");
  }
  if (!Number.isSafeInteger(input.cleaningFeeCents) || input.cleaningFeeCents < 0) {
    throw new RangeError("Cleaning fee cents must be a non-negative safe integer.");
  }
  if (!Number.isSafeInteger(input.minNights) || input.minNights < 1) {
    throw new RangeError("Minimum nights must be a positive safe integer.");
  }
  if (!Number.isSafeInteger(input.maxGuests) || input.maxGuests < 1) {
    throw new RangeError("Maximum guests must be a positive safe integer.");
  }

  const subtotalCents = nights * input.nightlyPriceCents;
  const totalPriceCents = subtotalCents + input.cleaningFeeCents;
  if (!Number.isSafeInteger(subtotalCents) || !Number.isSafeInteger(totalPriceCents)) {
    throw new RangeError("Calculated quote amount exceeds safe integer range.");
  }

  // Only dates inside half-open [checkIn, checkOut) block this stay; checkOut itself is allowed.
  const unavailableSet = new Set<string>();
  for (const date of input.unavailableDates) {
    if (isValidIsoDate(date) && date >= input.checkIn && date < input.checkOut) {
      unavailableSet.add(date);
    }
  }
  const unavailableDates = Array.from(unavailableSet).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );

  const reasons: QuoteValidationReason[] = [];
  if (unavailableDates.length > 0) {
    reasons.push({
      code: "DATES_UNAVAILABLE",
      message: "One or more selected nights are unavailable.",
    });
  }
  if (nights < input.minNights) {
    reasons.push({
      code: "BELOW_MIN_NIGHTS",
      message: `Minimum stay is ${input.minNights} ${input.minNights === 1 ? "night" : "nights"}.`,
    });
  }
  if (input.guests > input.maxGuests) {
    reasons.push({
      code: "EXCEEDS_MAX_GUESTS",
      message: `This stay accommodates up to ${input.maxGuests} ${input.maxGuests === 1 ? "guest" : "guests"}.`,
    });
  }

  return {
    listingId: input.listingId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    guests: input.guests,
    nights,
    nightlyPriceCents: input.nightlyPriceCents,
    subtotalCents,
    cleaningFeeCents: input.cleaningFeeCents,
    totalPriceCents,
    available: reasons.length === 0,
    unavailableDates,
    reasons,
  };
}

export function parseAmenitiesQuery(
  raw: string | readonly string[] | undefined,
): ParseAmenitiesQueryResult {
  if (raw === undefined) {
    return { ok: true, amenities: undefined };
  }

  const segments = typeof raw === "string" ? [raw] : raw;
  const tokens: string[] = [];
  let totalRawLength = 0;

  for (const segment of segments) {
    totalRawLength += segment.length;
    if (totalRawLength > MAX_AMENITIES_QUERY_LENGTH) {
      return {
        ok: false,
        invalidValues: [],
        message: `Amenities filter must be at most ${MAX_AMENITIES_QUERY_LENGTH} characters.`,
      };
    }

    if (!noNullByte(segment)) {
      return {
        ok: false,
        invalidValues: [],
        message: "Amenities contains invalid characters.",
      };
    }

    for (const part of segment.split(",")) {
      const trimmed = part.trim();
      if (trimmed.length > 0) {
        tokens.push(trimmed);
        if (tokens.length > MAX_AMENITY_QUERY_TOKENS) {
          return {
            ok: false,
            invalidValues: [],
            message: `Too many amenities provided (maximum ${MAX_AMENITY_QUERY_TOKENS}).`,
          };
        }
      }
    }
  }

  if (tokens.length === 0) {
    return { ok: true, amenities: undefined };
  }

  const valid: ListingAmenity[] = [];
  const seenValid = new Set<ListingAmenity>();
  const invalid: string[] = [];
  const seenInvalid = new Set<string>();

  for (const token of tokens) {
    if (LISTING_AMENITY_SET.has(token)) {
      const amenity = token as ListingAmenity;
      if (!seenValid.has(amenity)) {
        seenValid.add(amenity);
        valid.push(amenity);
      }
    } else if (!seenInvalid.has(token)) {
      seenInvalid.add(token);
      invalid.push(token);
    }
  }

  if (invalid.length > 0) {
    return {
      ok: false,
      invalidValues: invalid,
      message: `Invalid amenity value(s): ${invalid.join(", ")}.`,
    };
  }

  return { ok: true, amenities: valid };
}

function emptyStringToUndefined(value: unknown): unknown {
  if (typeof value === "string" && value.trim().length === 0) {
    return undefined;
  }
  return value;
}

// Strict integer parser avoids z.coerce.number() turning "", null, or decimals into bogus values.
function createStrictQueryIntSchema(label: string, min: number, max: number) {
  return z
    .union([z.string(), z.number()], {
      required_error: `${label} is required.`,
      invalid_type_error: `${label} must be a whole number.`,
    })
    .transform((raw, ctx): number => {
      let parsed: number;

      if (typeof raw === "number") {
        if (!Number.isSafeInteger(raw)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${label} must be a whole number.`,
          });
          return z.NEVER;
        }
        parsed = raw;
      } else {
        const trimmed = raw.trim();
        if (trimmed.length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${label} is required.`,
          });
          return z.NEVER;
        }
        if (!STRICT_INT_RE.test(trimmed)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${label} must be a whole number.`,
          });
          return z.NEVER;
        }
        parsed = Number(trimmed);
        if (!Number.isSafeInteger(parsed)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${label} must be between ${min} and ${max}.`,
          });
          return z.NEVER;
        }
      }

      if (parsed < min) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} must be at least ${min}.`,
        });
        return z.NEVER;
      }
      if (parsed > max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} must be at most ${max}.`,
        });
        return z.NEVER;
      }

      return parsed;
    });
}

function createOptionalStrictQueryIntSchema(label: string, min: number, max: number) {
  return z.preprocess(
    emptyStringToUndefined,
    createStrictQueryIntSchema(label, min, max).optional(),
  );
}

function refineHalfOpenStayRange(
  checkIn: string,
  checkOut: string,
  ctx: z.RefinementCtx,
): void {
  if (!isValidIsoDate(checkIn) || !isValidIsoDate(checkOut)) {
    return;
  }

  const diffMs = parseIsoDate(checkOut).getTime() - parseIsoDate(checkIn).getTime();
  if (diffMs <= 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["check_out"],
      message: "Check-out date must be after check-in date.",
    });
    return;
  }

  const nights = Math.trunc(diffMs / MS_PER_UTC_DAY);
  if (nights > MAX_STAY_NIGHTS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["check_out"],
      message: `Stay length cannot exceed ${MAX_STAY_NIGHTS} nights.`,
    });
  }
}

export const publicListingSortSchema = z.enum(PUBLIC_LISTING_SORTS, {
  errorMap: () => ({
    message: "Sort must be one of newest, price_asc, price_desc, or rating_desc.",
  }),
});

export const quoteReasonCodeSchema = z.enum(QUOTE_REASON_CODES, {
  errorMap: () => ({
    message:
      "Reason code must be one of DATES_UNAVAILABLE, BELOW_MIN_NIGHTS, or EXCEEDS_MAX_GUESTS.",
  }),
});

const optionalSearchKeywordSchema = z.preprocess(
  emptyStringToUndefined,
  z
    .string({ invalid_type_error: "Search query must be a string." })
    .trim()
    .max(
      MAX_SEARCH_QUERY_LENGTH,
      `Search query must be at most ${MAX_SEARCH_QUERY_LENGTH} characters.`,
    )
    .refine(noNullByte, "Search query contains invalid characters.")
    .optional(),
);

const optionalPropertyTypeQuerySchema = z.preprocess(
  emptyStringToUndefined,
  z
    .enum(PROPERTY_TYPES, {
      errorMap: () => ({
        message:
          "Property type must be one of apartment, house, villa, studio, or private_room.",
      }),
    })
    .optional(),
);

const optionalAmenitiesQuerySchema = z
  .union([z.string(), z.array(z.string())], {
    invalid_type_error: "Amenities must be a comma-separated string or array of strings.",
  })
  .optional()
  .transform((raw, ctx): ListingAmenity[] | undefined => {
    const result = parseAmenitiesQuery(raw);
    if (!result.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: result.message,
      });
      return z.NEVER;
    }
    return result.amenities;
  });

export const publicListingSearchQuerySchema = z
  .object({
    q: optionalSearchKeywordSchema,
    check_in: z.preprocess(emptyStringToUndefined, isoDateStringSchema.optional()),
    check_out: z.preprocess(emptyStringToUndefined, isoDateStringSchema.optional()),
    guests: createOptionalStrictQueryIntSchema("Guests", 1, MAX_SEARCH_GUESTS),
    min_price_cents: createOptionalStrictQueryIntSchema(
      "Minimum price",
      0,
      MAX_LISTING_PRICE_CENTS,
    ),
    max_price_cents: createOptionalStrictQueryIntSchema(
      "Maximum price",
      0,
      MAX_LISTING_PRICE_CENTS,
    ),
    property_type: optionalPropertyTypeQuerySchema,
    amenities: optionalAmenitiesQuerySchema,
    sort: z.preprocess(
      emptyStringToUndefined,
      publicListingSortSchema.optional().default("newest"),
    ),
  })
  .superRefine((data, ctx) => {
    if (data.check_in !== undefined && data.check_out === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["check_out"],
        message: "Check-out date is required when check-in date is provided.",
      });
    } else if (data.check_in === undefined && data.check_out !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["check_in"],
        message: "Check-in date is required when check-out date is provided.",
      });
    } else if (data.check_in !== undefined && data.check_out !== undefined) {
      refineHalfOpenStayRange(data.check_in, data.check_out, ctx);
    }

    if (
      data.min_price_cents !== undefined &&
      data.max_price_cents !== undefined &&
      data.min_price_cents > data.max_price_cents
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["max_price_cents"],
        message: "Maximum price must be greater than or equal to minimum price.",
      });
    }
  });

export const publicListingDetailQuerySchema = z.object({
  month: z.preprocess(emptyStringToUndefined, calendarMonthStringSchema.optional()),
});

export const listingQuoteQuerySchema = z
  .object({
    check_in: isoDateStringSchema,
    check_out: isoDateStringSchema,
    guests: createStrictQueryIntSchema("Guests", 1, MAX_SEARCH_GUESTS),
  })
  .superRefine((data, ctx) => {
    refineHalfOpenStayRange(data.check_in, data.check_out, ctx);
  });

export type PublicListingSearchQueryInput = z.infer<
  typeof publicListingSearchQuerySchema
>;
export type PublicListingDetailQueryInput = z.infer<
  typeof publicListingDetailQuerySchema
>;
export type ListingQuoteQueryInput = z.infer<typeof listingQuoteQuerySchema>;
