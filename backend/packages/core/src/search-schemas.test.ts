import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  MAX_LISTING_PRICE_CENTS,
  MAX_SEARCH_GUESTS,
  MAX_SEARCH_QUERY_LENGTH,
  MAX_STAY_NIGHTS,
  PUBLIC_LISTING_SORTS,
  QUOTE_REASON_CODES,
  calculateStayQuote,
  escapeLikePattern,
  expandHalfOpenNights,
  getLastStayNight,
  listingQuoteQuerySchema,
  parseAmenitiesQuery,
  publicListingDetailQuerySchema,
  publicListingSearchQuerySchema,
} from "./index.js";

describe("search-schemas constants and half-open UTC date helpers", () => {
  it("exports expected enums and bounds", () => {
    expect(PUBLIC_LISTING_SORTS).toEqual([
      "newest",
      "price_asc",
      "price_desc",
      "rating_desc",
    ]);
    expect(QUOTE_REASON_CODES).toEqual([
      "DATES_UNAVAILABLE",
      "BELOW_MIN_NIGHTS",
      "EXCEEDS_MAX_GUESTS",
    ]);
    expect(MAX_STAY_NIGHTS).toBe(365);
    expect(MAX_SEARCH_QUERY_LENGTH).toBe(100);
    expect(MAX_SEARCH_GUESTS).toBe(50);
  });

  it("expands half-open stay nights [check_in, check_out) accurately across boundaries", () => {
    expect(expandHalfOpenNights("2027-06-10", "2027-06-11")).toEqual(["2027-06-10"]);
    expect(expandHalfOpenNights("2027-06-10", "2027-06-13")).toEqual([
      "2027-06-10",
      "2027-06-11",
      "2027-06-12",
    ]);
    expect(expandHalfOpenNights("2028-02-28", "2028-03-02")).toEqual([
      "2028-02-28",
      "2028-02-29",
      "2028-03-01",
    ]);
    expect(expandHalfOpenNights("2027-12-30", "2028-01-02")).toEqual([
      "2027-12-30",
      "2027-12-31",
      "2028-01-01",
    ]);
    expect(expandHalfOpenNights("2027-01-01", "2028-01-01")).toHaveLength(365);
  });

  it("rejects invalid, non-positive, or over-limit stay date ranges", () => {
    expect(() => expandHalfOpenNights("2027-06-10", "2027-06-10")).toThrow(RangeError);
    expect(() => expandHalfOpenNights("2027-06-12", "2027-06-10")).toThrow(RangeError);
    expect(() => expandHalfOpenNights("2027-01-01", "2028-01-02")).toThrow(RangeError);
    expect(() => expandHalfOpenNights("2027-02-29", "2027-03-02")).toThrow(RangeError);
  });

  it("computes the last occupied stay night in UTC", () => {
    expect(getLastStayNight("2027-06-10", "2027-06-11")).toBe("2027-06-10");
    expect(getLastStayNight("2027-06-10", "2027-06-13")).toBe("2027-06-12");
    expect(getLastStayNight("2028-02-28", "2028-03-01")).toBe("2028-02-29");
    expect(() => getLastStayNight("2027-06-10", "2027-06-10")).toThrow(RangeError);
    expect(() => getLastStayNight("2027-01-01", "2028-01-02")).toThrow(RangeError);
  });

  it("escapes LIKE/ILIKE wildcard and escape characters safely", () => {
    expect(escapeLikePattern("Da Nang")).toBe("Da Nang");
    expect(escapeLikePattern("50%_off\\deal")).toBe("50\\%\\_off\\\\deal");
    expect(escapeLikePattern("%%%___\\\\")).toBe("\\%\\%\\%\\_\\_\\_\\\\\\\\");
  });
});

describe("calculateStayQuote", () => {
  const listingId = "11111111-1111-4111-8111-111111111111";

  it("computes integer cents quote with cleaning fee > 0 and $0 cleaning fee", () => {
    const withFee = calculateStayQuote({
      listingId,
      checkIn: "2027-06-10",
      checkOut: "2027-06-13",
      guests: 2,
      nightlyPriceCents: 12_500,
      cleaningFeeCents: 3_500,
      minNights: 2,
      maxGuests: 4,
      unavailableDates: ["2027-06-09", "2027-06-13", "2027-06-14"],
    });

    expect(withFee).toEqual({
      listingId,
      checkIn: "2027-06-10",
      checkOut: "2027-06-13",
      guests: 2,
      nights: 3,
      nightlyPriceCents: 12_500,
      subtotalCents: 37_500,
      cleaningFeeCents: 3_500,
      totalPriceCents: 41_000,
      available: true,
      unavailableDates: [],
      reasons: [],
    });

    const withoutFee = calculateStayQuote({
      listingId,
      checkIn: "2027-06-10",
      checkOut: "2027-06-11",
      guests: 4,
      nightlyPriceCents: 9_999,
      cleaningFeeCents: 0,
      minNights: 1,
      maxGuests: 4,
      unavailableDates: [],
    });

    expect(withoutFee.nights).toBe(1);
    expect(withoutFee.subtotalCents).toBe(9_999);
    expect(withoutFee.cleaningFeeCents).toBe(0);
    expect(withoutFee.totalPriceCents).toBe(9_999);
    expect(withoutFee.available).toBe(true);
    expect(withoutFee.reasons).toEqual([]);
  });

  it("reports individual unavailability reasons accurately", () => {
    const blocked = calculateStayQuote({
      listingId,
      checkIn: "2027-06-10",
      checkOut: "2027-06-14",
      guests: 2,
      nightlyPriceCents: 10_000,
      cleaningFeeCents: 2_000,
      minNights: 1,
      maxGuests: 4,
      unavailableDates: ["2027-06-12", "2027-06-11", "2027-06-12", "2027-06-14"],
    });
    expect(blocked.available).toBe(false);
    expect(blocked.unavailableDates).toEqual(["2027-06-11", "2027-06-12"]);
    expect(blocked.reasons.map((reason) => reason.code)).toEqual(["DATES_UNAVAILABLE"]);

    const shortStay = calculateStayQuote({
      listingId,
      checkIn: "2027-06-10",
      checkOut: "2027-06-12",
      guests: 2,
      nightlyPriceCents: 10_000,
      cleaningFeeCents: 0,
      minNights: 3,
      maxGuests: 4,
      unavailableDates: [],
    });
    expect(shortStay.available).toBe(false);
    expect(shortStay.reasons.map((reason) => reason.code)).toEqual(["BELOW_MIN_NIGHTS"]);

    const tooManyGuests = calculateStayQuote({
      listingId,
      checkIn: "2027-06-10",
      checkOut: "2027-06-13",
      guests: 5,
      nightlyPriceCents: 10_000,
      cleaningFeeCents: 0,
      minNights: 2,
      maxGuests: 4,
      unavailableDates: [],
    });
    expect(tooManyGuests.available).toBe(false);
    expect(tooManyGuests.reasons.map((reason) => reason.code)).toEqual([
      "EXCEEDS_MAX_GUESTS",
    ]);
  });

  it("collects all violated reasons together when multiple rules fail", () => {
    const combined = calculateStayQuote({
      listingId,
      checkIn: "2027-06-10",
      checkOut: "2027-06-12",
      guests: 6,
      nightlyPriceCents: 15_000,
      cleaningFeeCents: 5_000,
      minNights: 4,
      maxGuests: 2,
      unavailableDates: ["2027-06-10"],
    });

    expect(combined.available).toBe(false);
    expect(combined.subtotalCents).toBe(30_000);
    expect(combined.totalPriceCents).toBe(35_000);
    expect(combined.unavailableDates).toEqual(["2027-06-10"]);
    expect(combined.reasons.map((reason) => reason.code)).toEqual([
      "DATES_UNAVAILABLE",
      "BELOW_MIN_NIGHTS",
      "EXCEEDS_MAX_GUESTS",
    ]);
  });

  it("rejects non-integer or invalid pricing and stay inputs", () => {
    expect(() =>
      calculateStayQuote({
        listingId,
        checkIn: "2027-06-10",
        checkOut: "2027-06-10",
        guests: 2,
        nightlyPriceCents: 10_000,
        cleaningFeeCents: 0,
        minNights: 1,
        maxGuests: 2,
        unavailableDates: [],
      }),
    ).toThrow(RangeError);

    expect(() =>
      calculateStayQuote({
        listingId,
        checkIn: "2027-06-10",
        checkOut: "2027-06-12",
        guests: 2,
        nightlyPriceCents: 100.5,
        cleaningFeeCents: 0,
        minNights: 1,
        maxGuests: 2,
        unavailableDates: [],
      }),
    ).toThrow(RangeError);

    expect(() =>
      calculateStayQuote({
        listingId,
        checkIn: "2027-06-10",
        checkOut: "2027-06-12",
        guests: 2,
        nightlyPriceCents: 10_000,
        cleaningFeeCents: -1,
        minNights: 1,
        maxGuests: 2,
        unavailableDates: [],
      }),
    ).toThrow(RangeError);
  });
});

describe("parseAmenitiesQuery", () => {
  it("treats undefined, blank strings, and empty commas as unfiltered", () => {
    expect(parseAmenitiesQuery(undefined)).toEqual({ ok: true, amenities: undefined });
    expect(parseAmenitiesQuery("")).toEqual({ ok: true, amenities: undefined });
    expect(parseAmenitiesQuery("   ,  , ")).toEqual({ ok: true, amenities: undefined });
    expect(parseAmenitiesQuery(["", " , "])).toEqual({ ok: true, amenities: undefined });
  });

  it("normalizes and deduplicates comma-separated and repeated values", () => {
    expect(parseAmenitiesQuery("wifi, kitchen, wifi")).toEqual({
      ok: true,
      amenities: ["wifi", "kitchen"],
    });
    expect(parseAmenitiesQuery(["wifi,ac", "kitchen", "ac"])).toEqual({
      ok: true,
      amenities: ["wifi", "ac", "kitchen"],
    });
  });

  it("rejects unknown amenities, NUL bytes, and excessive token counts", () => {
    const unknown = parseAmenitiesQuery("wifi,sauna,jacuzzi,sauna");
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.invalidValues).toEqual(["sauna", "jacuzzi"]);
      expect(unknown.message).toContain("sauna");
    }

    const withNul = parseAmenitiesQuery("wifi\0");
    expect(withNul.ok).toBe(false);

    const tooMany = parseAmenitiesQuery(Array.from({ length: 51 }, () => "wifi").join(","));
    expect(tooMany.ok).toBe(false);

    const tooLongCommas = parseAmenitiesQuery(",".repeat(501));
    expect(tooLongCommas.ok).toBe(false);
  });
});

describe("publicListingSearchQuerySchema", () => {
  it("parses empty and blank optional query params with newest default", () => {
    const empty = publicListingSearchQuerySchema.safeParse({});
    expect(empty.success).toBe(true);
    if (empty.success) {
      expect(empty.data).toEqual({
        q: undefined,
        check_in: undefined,
        check_out: undefined,
        guests: undefined,
        min_price_cents: undefined,
        max_price_cents: undefined,
        property_type: undefined,
        amenities: undefined,
        sort: "newest",
      });
    }

    const blanks = publicListingSearchQuerySchema.safeParse({
      q: "   ",
      check_in: "",
      check_out: "",
      guests: "",
      min_price_cents: "  ",
      max_price_cents: "",
      property_type: "",
      amenities: " , ",
      sort: "",
    });
    expect(blanks.success).toBe(true);
    if (blanks.success) {
      expect(blanks.data.guests).toBeUndefined();
      expect(blanks.data.min_price_cents).toBeUndefined();
      expect(blanks.data.max_price_cents).toBeUndefined();
      expect(blanks.data.amenities).toBeUndefined();
      expect(blanks.data.sort).toBe("newest");
    }
  });

  it("parses a full combination of search, filter, and sort parameters", () => {
    const result = publicListingSearchQuerySchema.safeParse({
      q: "  Da Nang  ",
      check_in: "2027-06-10",
      check_out: "2027-06-14",
      guests: "4",
      min_price_cents: "0",
      max_price_cents: String(MAX_LISTING_PRICE_CENTS),
      property_type: "villa",
      amenities: ["wifi,kitchen", "pool"],
      sort: "rating_desc",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        q: "Da Nang",
        check_in: "2027-06-10",
        check_out: "2027-06-14",
        guests: 4,
        min_price_cents: 0,
        max_price_cents: MAX_LISTING_PRICE_CENTS,
        property_type: "villa",
        amenities: ["wifi", "kitchen", "pool"],
        sort: "rating_desc",
      });
    }
  });

  it("rejects unpaired dates, invalid date ordering, and > 365 nights", () => {
    expect(
      publicListingSearchQuerySchema.safeParse({ check_in: "2027-06-10" }).success,
    ).toBe(false);
    expect(
      publicListingSearchQuerySchema.safeParse({ check_out: "2027-06-12" }).success,
    ).toBe(false);
    expect(
      publicListingSearchQuerySchema.safeParse({
        check_in: "2027-06-12",
        check_out: "2027-06-12",
      }).success,
    ).toBe(false);
    expect(
      publicListingSearchQuerySchema.safeParse({
        check_in: "2027-06-14",
        check_out: "2027-06-12",
      }).success,
    ).toBe(false);
    expect(
      publicListingSearchQuerySchema.safeParse({
        check_in: "2027-01-01",
        check_out: "2028-01-02",
      }).success,
    ).toBe(false);
    expect(
      publicListingSearchQuerySchema.safeParse({
        check_in: "2027-02-29",
        check_out: "2027-03-02",
      }).success,
    ).toBe(false);
  });

  it("rejects invalid integers, reversed price range, bad q, bad enums", () => {
    expect(
      publicListingSearchQuerySchema.safeParse({
        min_price_cents: "20000",
        max_price_cents: "10000",
      }).success,
    ).toBe(false);
    expect(publicListingSearchQuerySchema.safeParse({ guests: "0" }).success).toBe(false);
    expect(publicListingSearchQuerySchema.safeParse({ guests: "51" }).success).toBe(
      false,
    );
    expect(publicListingSearchQuerySchema.safeParse({ guests: "2.5" }).success).toBe(
      false,
    );
    expect(publicListingSearchQuerySchema.safeParse({ guests: "12abc" }).success).toBe(
      false,
    );
    expect(publicListingSearchQuerySchema.safeParse({ guests: "-1" }).success).toBe(
      false,
    );
    expect(
      publicListingSearchQuerySchema.safeParse({ min_price_cents: "-1" }).success,
    ).toBe(false);
    expect(
      publicListingSearchQuerySchema.safeParse({ max_price_cents: "100000001" }).success,
    ).toBe(false);
    expect(
      publicListingSearchQuerySchema.safeParse({ q: "a".repeat(101) }).success,
    ).toBe(false);
    expect(publicListingSearchQuerySchema.safeParse({ q: "bad\0query" }).success).toBe(
      false,
    );
    expect(
      publicListingSearchQuerySchema.safeParse({ property_type: "castle" }).success,
    ).toBe(false);
    expect(
      publicListingSearchQuerySchema.safeParse({ amenities: "wifi,invalid" }).success,
    ).toBe(false);
    expect(publicListingSearchQuerySchema.safeParse({ sort: "cheapest" }).success).toBe(
      false,
    );
  });
});

describe("publicListingDetailQuerySchema and listingQuoteQuerySchema", () => {
  it("validates optional month query on public listing detail", () => {
    const empty = publicListingDetailQuerySchema.safeParse({});
    expect(empty.success).toBe(true);
    if (empty.success) {
      expect(empty.data.month).toBeUndefined();
    }

    const blank = publicListingDetailQuerySchema.safeParse({ month: "  " });
    expect(blank.success).toBe(true);
    if (blank.success) {
      expect(blank.data.month).toBeUndefined();
    }

    const valid = publicListingDetailQuerySchema.safeParse({ month: "2027-06" });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.month).toBe("2027-06");
    }

    expect(publicListingDetailQuerySchema.safeParse({ month: "2027-13" }).success).toBe(
      false,
    );
    expect(publicListingDetailQuerySchema.safeParse({ month: "0050-01" }).success).toBe(
      false,
    );
  });

  it("validates required quote query parameters strictly", () => {
    const valid = listingQuoteQuerySchema.safeParse({
      check_in: "2027-06-10",
      check_out: "2027-06-13",
      guests: "3",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data).toEqual({
        check_in: "2027-06-10",
        check_out: "2027-06-13",
        guests: 3,
      });
    }

    expect(
      listingQuoteQuerySchema.safeParse({
        check_in: "2027-06-10",
        check_out: "2027-06-13",
        guests: "",
      }).success,
    ).toBe(false);
    expect(
      listingQuoteQuerySchema.safeParse({
        check_in: "2027-06-10",
        check_out: "2027-06-13",
        guests: "0",
      }).success,
    ).toBe(false);
    expect(
      listingQuoteQuerySchema.safeParse({
        check_in: "2027-06-10",
        check_out: "2027-06-13",
        guests: "2.5",
      }).success,
    ).toBe(false);
    expect(
      listingQuoteQuerySchema.safeParse({
        check_in: "2027-06-10",
        check_out: "2027-06-10",
        guests: "2",
      }).success,
    ).toBe(false);
    expect(
      listingQuoteQuerySchema.safeParse({
        check_in: "2027-01-01",
        check_out: "2028-01-02",
        guests: "2",
      }).success,
    ).toBe(false);
  });
});

describe("OpenAPI public listing search, detail, and quote contract", () => {
  it("declares all 3 public operations and 9 schemas with strict privacy guarantees", () => {
    const openapiPath = path.resolve(
      import.meta.dirname,
      "../../../../contracts/openapi.yaml",
    );
    const rawYaml = fs.readFileSync(openapiPath, "utf8");
    const spec = YAML.parse(rawYaml) as {
      paths: Record<
        string,
        Record<
          string,
          {
            operationId?: string;
            parameters?: Array<{ name: string; in: string; required?: boolean }>;
            responses?: Record<string, unknown>;
          }
        >
      >;
      components: {
        schemas: Record<
          string,
          {
            enum?: string[];
            additionalProperties?: boolean;
            required?: string[];
            properties?: Record<string, unknown>;
          }
        >;
      };
    };

    const listOp = spec.paths["/api/v1/listings"]?.get;
    expect(listOp?.operationId).toBe("listPublicListings");
    expect(listOp?.parameters?.map((param) => param.name)).toEqual([
      "q",
      "check_in",
      "check_out",
      "guests",
      "min_price_cents",
      "max_price_cents",
      "property_type",
      "amenities",
      "sort",
    ]);
    expect(listOp?.responses).toHaveProperty("200");
    expect(listOp?.responses).toHaveProperty("400");

    const detailOp = spec.paths["/api/v1/listings/{listingId}"]?.get;
    expect(detailOp?.operationId).toBe("getPublicListingDetail");
    expect(detailOp?.parameters?.map((param) => param.name)).toEqual([
      "listingId",
      "month",
    ]);
    expect(detailOp?.responses).toHaveProperty("200");
    expect(detailOp?.responses).toHaveProperty("400");
    expect(detailOp?.responses).toHaveProperty("404");

    const quoteOp = spec.paths["/api/v1/listings/{listingId}/quote"]?.get;
    expect(quoteOp?.operationId).toBe("getListingQuote");
    expect(quoteOp?.parameters?.map((param) => param.name)).toEqual([
      "listingId",
      "check_in",
      "check_out",
      "guests",
    ]);
    expect(quoteOp?.responses).toHaveProperty("200");
    expect(quoteOp?.responses).toHaveProperty("400");
    expect(quoteOp?.responses).toHaveProperty("404");

    const expectedSchemas = [
      "PublicListingSort",
      "PublicListingHost",
      "PublicListingDetail",
      "PublicListingCalendarMonth",
      "PublicListingDetailResponse",
      "QuoteReasonCode",
      "QuoteValidationReason",
      "ListingQuote",
      "ListingQuoteResponse",
    ] as const;

    for (const schemaName of expectedSchemas) {
      expect(
        spec.components.schemas[schemaName],
        `Missing OpenAPI schema ${schemaName}`,
      ).toBeDefined();
    }

    expect(spec.components.schemas.PublicListingSort?.enum).toEqual([
      ...PUBLIC_LISTING_SORTS,
    ]);
    expect(spec.components.schemas.QuoteReasonCode?.enum).toEqual([
      ...QUOTE_REASON_CODES,
    ]);

    const objectSchemas = [
      "PublicListingHost",
      "PublicListingDetail",
      "PublicListingCalendarMonth",
      "PublicListingDetailResponse",
      "QuoteValidationReason",
      "ListingQuote",
      "ListingQuoteResponse",
    ] as const;
    for (const schemaName of objectSchemas) {
      expect(spec.components.schemas[schemaName]?.additionalProperties).toBe(false);
    }

    const detailRequired = spec.components.schemas.PublicListingDetail?.required ?? [];
    expect(detailRequired).toHaveLength(25);
    expect(detailRequired).toContain("is_favorited");
    expect(detailRequired).not.toContain("full_address");
    expect(detailRequired).not.toContain("check_in_instructions");

    const detailProperties = Object.keys(
      spec.components.schemas.PublicListingDetail?.properties ?? {},
    );
    // full_address and check_in_instructions are optional properties unlocked only for host or confirmed/completed guest.
    expect(detailProperties).toHaveLength(27);
    expect(detailProperties).toContain("is_favorited");
    expect(detailProperties).toContain("full_address");
    expect(detailProperties).toContain("check_in_instructions");

    const hostProperties = Object.keys(
      spec.components.schemas.PublicListingHost?.properties ?? {},
    );
    expect(hostProperties).toEqual(["id", "full_name", "avatar_url"]);
    expect(hostProperties).not.toContain("email");
    expect(hostProperties).not.toContain("phone");

    const calendarProperties = Object.keys(
      spec.components.schemas.PublicListingCalendarMonth?.properties ?? {},
    );
    expect(calendarProperties).toEqual(["month", "unavailable_dates"]);
    expect(calendarProperties).not.toContain("reason");
  });
});
