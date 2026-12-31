import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  CANCELLATION_POLICIES,
  HOST_MUTABLE_LISTING_STATUSES,
  LISTING_AMENITIES,
  LISTING_STATUSES,
  MAX_LISTING_PHOTOS,
  MAX_LISTING_PRICE_CENTS,
  PROPERTY_TYPES,
  amenitiesSchema,
  bathroomsSchema,
  createHostListingSchema,
  evaluatePublishRequirements,
  listingIdParamSchema,
  parseUsdDollarsToCents,
  photoIdParamSchema,
  reorderListingPhotosSchema,
  updateHostListingSchema,
  updateListingStatusSchema,
  type PublishCandidate,
} from "./index.js";

const VALID_CREATE_PAYLOAD = {
  title: "  Sunny Loft Near Arts District  ",
  description: "  Bright loft with skyline views and dedicated desk.  ",
  property_type: "apartment",
  city: "  Portland  ",
  neighborhood: "  Pearl District  ",
  full_address: "  412 NW 10th Ave, Apt 5B  ",
  check_in_instructions: "  Keypad code sent on confirmation.  ",
  house_rules: "  No smoking indoors.  ",
  max_guests: 4,
  bedrooms: 2,
  beds: 2,
  bathrooms: 1.5,
  amenities: ["wifi", "kitchen", "wifi", "workspace", "kitchen"],
  nightly_price_cents: 14500,
  cleaning_fee_cents: 3500,
  min_nights: 2,
  cancellation_policy: "moderate",
};

const VALID_PUBLISH_CANDIDATE: PublishCandidate = {
  title: "Sunny Loft Near Arts District",
  description: "Bright loft with skyline views and dedicated desk.",
  propertyType: "apartment",
  city: "Portland",
  neighborhood: "Pearl District",
  fullAddress: "412 NW 10th Ave, Apt 5B",
  maxGuests: 4,
  bedrooms: 2,
  beds: 2,
  bathrooms: 1.5,
  nightlyPriceCents: 14500,
  cleaningFeeCents: 3500,
  minNights: 2,
};

describe("listing-schemas constants and params", () => {
  it("exports expected enums and limits", () => {
    expect(PROPERTY_TYPES).toEqual([
      "apartment",
      "house",
      "villa",
      "studio",
      "private_room",
    ]);
    expect(LISTING_AMENITIES).toEqual([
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
    ]);
    expect(CANCELLATION_POLICIES).toEqual(["flexible", "moderate", "strict"]);
    expect(LISTING_STATUSES).toEqual(["draft", "published", "unlisted", "suspended"]);
    expect(HOST_MUTABLE_LISTING_STATUSES).toEqual(["draft", "published", "unlisted"]);
    expect(MAX_LISTING_PHOTOS).toBe(15);
    expect(MAX_LISTING_PRICE_CENTS).toBe(100_000_000);
  });

  it("validates UUID path params", () => {
    const validUuid = "550e8400-e29b-41d4-a716-446655440000";
    expect(listingIdParamSchema.safeParse(validUuid).success).toBe(true);
    expect(photoIdParamSchema.safeParse(validUuid).success).toBe(true);
    expect(listingIdParamSchema.safeParse("not-a-uuid").success).toBe(false);
    expect(photoIdParamSchema.safeParse("12345").success).toBe(false);
  });
});

describe("bathroomsSchema & amenitiesSchema", () => {
  it("accepts 0.5 increments between 0.5 and 50 and rejects invalid values", () => {
    for (const valid of [0.5, 1, 1.5, 2, 2.5, 10.5, 50]) {
      expect(bathroomsSchema.safeParse(valid).success).toBe(true);
    }

    for (const invalid of [0, -1, 0.25, 1.3, 2.75, 50.5, Number.NaN, Infinity, "1.5"]) {
      expect(bathroomsSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("deduplicates amenities while preserving first-seen order", () => {
    const parsed = amenitiesSchema.safeParse([
      "workspace",
      "wifi",
      "workspace",
      "ac",
      "wifi",
    ]);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual(["workspace", "wifi", "ac"]);
    }

    expect(amenitiesSchema.safeParse(["wifi", "sauna"]).success).toBe(false);
  });
});

describe("createHostListingSchema", () => {
  it("trims text, deduplicates amenities, and applies draft defaults", () => {
    const minimal = createHostListingSchema.safeParse({
      title: "  Cozy Studio Downtown  ",
      property_type: "studio",
      city: "Seattle",
      neighborhood: "Capitol Hill",
      max_guests: 2,
      bedrooms: 0,
      beds: 1,
      bathrooms: 1,
      nightly_price_cents: 0,
    });

    expect(minimal.success).toBe(true);
    if (minimal.success) {
      expect(minimal.data).toEqual({
        title: "Cozy Studio Downtown",
        description: "",
        property_type: "studio",
        city: "Seattle",
        neighborhood: "Capitol Hill",
        full_address: "",
        check_in_instructions: null,
        house_rules: null,
        max_guests: 2,
        bedrooms: 0,
        beds: 1,
        bathrooms: 1,
        amenities: [],
        nightly_price_cents: 0,
        cleaning_fee_cents: 0,
        min_nights: 1,
        cancellation_policy: "flexible",
      });
    }

    const full = createHostListingSchema.safeParse({
      ...VALID_CREATE_PAYLOAD,
      status: "published",
    });
    expect(full.success).toBe(true);
    if (full.success) {
      expect(full.data.title).toBe("Sunny Loft Near Arts District");
      expect(full.data.amenities).toEqual(["wifi", "kitchen", "workspace"]);
      expect("status" in full.data).toBe(false);
    }
  });

  it("normalizes empty nullable text fields to null and rejects invalid bounds or NUL bytes", () => {
    const cleared = createHostListingSchema.safeParse({
      ...VALID_CREATE_PAYLOAD,
      check_in_instructions: "   ",
      house_rules: "",
    });
    expect(cleared.success).toBe(true);
    if (cleared.success) {
      expect(cleared.data.check_in_instructions).toBeNull();
      expect(cleared.data.house_rules).toBeNull();
    }

    expect(
      createHostListingSchema.safeParse({ ...VALID_CREATE_PAYLOAD, title: "Hey" }).success,
    ).toBe(false);
    expect(
      createHostListingSchema.safeParse({
        ...VALID_CREATE_PAYLOAD,
        title: "a".repeat(121),
      }).success,
    ).toBe(false);
    expect(
      createHostListingSchema.safeParse({
        ...VALID_CREATE_PAYLOAD,
        title: "Valid\u0000Title",
      }).success,
    ).toBe(false);
    expect(
      createHostListingSchema.safeParse({
        ...VALID_CREATE_PAYLOAD,
        nightly_price_cents: -1,
      }).success,
    ).toBe(false);
    expect(
      createHostListingSchema.safeParse({
        ...VALID_CREATE_PAYLOAD,
        nightly_price_cents: MAX_LISTING_PRICE_CENTS + 1,
      }).success,
    ).toBe(false);
    expect(
      createHostListingSchema.safeParse({
        ...VALID_CREATE_PAYLOAD,
        nightly_price_cents: 120.5,
      }).success,
    ).toBe(false);
  });
});

describe("updateHostListingSchema", () => {
  it("keeps omitted fields absent and rejects empty or unknown-only payloads", () => {
    expect(updateHostListingSchema.safeParse({}).success).toBe(false);
    expect(updateHostListingSchema.safeParse({ status: "published" }).success).toBe(
      false,
    );

    const parsed = updateHostListingSchema.safeParse({
      title: "  Updated Title Here  ",
      house_rules: "   ",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        title: "Updated Title Here",
        house_rules: null,
      });
      expect("description" in parsed.data).toBe(false);
      expect("amenities" in parsed.data).toBe(false);
      expect("cleaning_fee_cents" in parsed.data).toBe(false);
      expect("min_nights" in parsed.data).toBe(false);
      expect("cancellation_policy" in parsed.data).toBe(false);
    }
  });
});

describe("updateListingStatusSchema & reorderListingPhotosSchema", () => {
  it("allows only host-mutable statuses and blocks suspended", () => {
    expect(updateListingStatusSchema.safeParse({ status: "draft" }).success).toBe(true);
    expect(updateListingStatusSchema.safeParse({ status: "published" }).success).toBe(
      true,
    );
    expect(updateListingStatusSchema.safeParse({ status: "unlisted" }).success).toBe(
      true,
    );
    expect(updateListingStatusSchema.safeParse({ status: "suspended" }).success).toBe(
      false,
    );
  });

  it("validates photo_ids uniqueness, UUID format, and count bounds", () => {
    const id1 = "550e8400-e29b-41d4-a716-446655440001";
    const id2 = "550e8400-e29b-41d4-a716-446655440002";

    expect(reorderListingPhotosSchema.safeParse({ photo_ids: [id1, id2] }).success).toBe(
      true,
    );
    expect(reorderListingPhotosSchema.safeParse({ photo_ids: [] }).success).toBe(false);
    expect(reorderListingPhotosSchema.safeParse({ photo_ids: [id1, id1] }).success).toBe(
      false,
    );
    expect(
      reorderListingPhotosSchema.safeParse({ photo_ids: ["not-a-uuid"] }).success,
    ).toBe(false);

    const sixteenUnique = Array.from(
      { length: MAX_LISTING_PHOTOS + 1 },
      (_, idx) =>
        `550e8400-e29b-41d4-a716-4466554400${String(idx).padStart(2, "0")}`,
    );
    expect(
      reorderListingPhotosSchema.safeParse({ photo_ids: sixteenUnique }).success,
    ).toBe(false);
  });
});

describe("evaluatePublishRequirements", () => {
  it("passes when all required fields and at least one photo are present", () => {
    const result = evaluatePublishRequirements(VALID_PUBLISH_CANDIDATE, 1);
    expect(result).toEqual({
      ok: true,
      missingFields: [],
      issues: [],
    });
  });

  it("reports missing photos, zero price, blank description/address, and invalid numbers", () => {
    const result = evaluatePublishRequirements(
      {
        ...VALID_PUBLISH_CANDIDATE,
        title: "Hi",
        description: "   ",
        fullAddress: "",
        bathrooms: 1.3,
        nightlyPriceCents: 0,
      },
      0,
    );

    expect(result.ok).toBe(false);
    expect(result.missingFields).toEqual([
      "title",
      "description",
      "full_address",
      "bathrooms",
      "nightly_price_cents",
      "photos",
    ]);
    expect(result.issues.map((issue) => issue.path)).toEqual(result.missingFields);
  });
});

describe("parseUsdDollarsToCents", () => {
  it("converts valid dollar strings to exact integer cents", () => {
    expect(parseUsdDollarsToCents("0")).toBe(0);
    expect(parseUsdDollarsToCents("0.00")).toBe(0);
    expect(parseUsdDollarsToCents("120")).toBe(12_000);
    expect(parseUsdDollarsToCents("  120.5  ")).toBe(12_050);
    expect(parseUsdDollarsToCents("19.99")).toBe(1_999);
    expect(parseUsdDollarsToCents("0.05")).toBe(5);
    expect(parseUsdDollarsToCents("1000000")).toBe(100_000_000);
  });

  it("rejects negative values, >2 decimal digits, empty strings, and non-numeric text", () => {
    for (const invalid of [
      "",
      "   ",
      "-10",
      "+10",
      "120.123",
      "120.",
      ".50",
      "$120",
      "1,200",
      "1e2",
      "abc",
      "99999999999999999999",
    ]) {
      expect(parseUsdDollarsToCents(invalid)).toBeNull();
    }
  });
});

describe("contracts/openapi.yaml listing paths and schemas", () => {
  it("defines all 8 listing path keys (10 operations) and DTO schemas", () => {
    const contractPath = path.resolve(
      import.meta.dirname,
      "../../../../contracts/openapi.yaml",
    );
    const spec = YAML.parse(fs.readFileSync(contractPath, "utf8")) as {
      paths: Record<string, Record<string, unknown>>;
      components: { schemas: Record<string, { required?: string[]; properties?: Record<string, unknown> }> };
    };

    const expectedOperations: Record<string, string[]> = {
      "/api/v1/host/listings": ["get", "post"],
      "/api/v1/host/listings/{listingId}": ["get", "patch"],
      "/api/v1/host/listings/{listingId}/status": ["patch"],
      "/api/v1/host/listings/{listingId}/photos": ["post"],
      "/api/v1/host/listings/{listingId}/photos/order": ["put"],
      "/api/v1/host/listings/{listingId}/photos/{photoId}/cover": ["patch"],
      "/api/v1/host/listings/{listingId}/photos/{photoId}": ["delete"],
      "/api/v1/listings": ["get"],
    };

    let operationCount = 0;
    for (const [routePath, methods] of Object.entries(expectedOperations)) {
      const pathItem = spec.paths[routePath];
      expect(pathItem, `Missing OpenAPI path ${routePath}`).toBeDefined();
      for (const method of methods) {
        expect(pathItem?.[method], `Missing ${method.toUpperCase()} ${routePath}`).toBeDefined();
        operationCount += 1;
      }
    }
    expect(operationCount).toBe(10);

    const hostListingRequired = spec.components.schemas.HostListing?.required ?? [];
    const publicListingRequired = spec.components.schemas.PublicListingSummary?.required ?? [];
    expect(hostListingRequired).toHaveLength(25);
    expect(publicListingRequired).toHaveLength(24);
    expect(publicListingRequired).toContain("is_favorited");
    expect(publicListingRequired).not.toContain("full_address");
    expect(publicListingRequired).not.toContain("check_in_instructions");
    expect(spec.components.schemas.PublicListingSummary?.properties?.full_address).toBeUndefined();
    expect(
      spec.components.schemas.PublicListingSummary?.properties?.check_in_instructions,
    ).toBeUndefined();
  });
});
