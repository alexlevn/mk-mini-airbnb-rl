import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  MAX_HOST_REPLY_LENGTH,
  MAX_REVIEW_COMMENT_LENGTH,
  MAX_REVIEW_RATING,
  MIN_REVIEW_COMMENT_LENGTH,
  MIN_REVIEW_RATING,
  PG_UNIQUE_VIOLATION_CODE,
  createBookingReviewSchema,
  hostReviewsQuerySchema,
  replyToReviewSchema,
  reviewIdParamSchema,
} from "./index.js";

const VALID_REVIEW_ID = "11111111-1111-4111-8111-111111111111";
const VALID_LISTING_ID = "22222222-2222-4222-8222-222222222222";

describe("review-favorite-schemas constants and reviewIdParamSchema", () => {
  it("exports expected review rating, length, and PostgreSQL unique violation constants", () => {
    expect(MIN_REVIEW_RATING).toBe(1);
    expect(MAX_REVIEW_RATING).toBe(5);
    expect(MIN_REVIEW_COMMENT_LENGTH).toBe(10);
    expect(MAX_REVIEW_COMMENT_LENGTH).toBe(1500);
    expect(MAX_HOST_REPLY_LENGTH).toBe(1000);
    expect(PG_UNIQUE_VIOLATION_CODE).toBe("23505");
  });

  it("validates reviewIdParamSchema UUIDs", () => {
    expect(reviewIdParamSchema.safeParse(VALID_REVIEW_ID).success).toBe(true);
    expect(reviewIdParamSchema.safeParse("not-a-uuid").success).toBe(false);
    expect(reviewIdParamSchema.safeParse("").success).toBe(false);
    expect(reviewIdParamSchema.safeParse(123).success).toBe(false);
  });
});

describe("createBookingReviewSchema", () => {
  it("accepts integer ratings 1 through 5 and trims valid comments at boundary lengths", () => {
    for (const rating of [1, 2, 3, 4, 5]) {
      const parsed = createBookingReviewSchema.safeParse({
        rating,
        comment: "  1234567890  ",
      });
      expect(parsed.success, `rating=${rating} should pass`).toBe(true);
      if (parsed.success) {
        expect(parsed.data).toEqual({
          rating,
          comment: "1234567890",
        });
      }
    }

    const exactMax = createBookingReviewSchema.safeParse({
      rating: 5,
      comment: `  ${"a".repeat(MAX_REVIEW_COMMENT_LENGTH)}  `,
    });
    expect(exactMax.success).toBe(true);
    if (exactMax.success) {
      expect(exactMax.data.comment.length).toBe(MAX_REVIEW_COMMENT_LENGTH);
    }
  });

  it("rejects out-of-range, non-integer, and non-numeric ratings", () => {
    for (const invalidRating of [0, -1, 6, 4.5, 1.1, Number.NaN, "5", null, undefined]) {
      const result = createBookingReviewSchema.safeParse({
        rating: invalidRating,
        comment: "Spotless loft and warm welcome!",
      });
      expect(result.success, `rating=${String(invalidRating)} should fail`).toBe(
        false,
      );
      if (!result.success) {
        expect(result.error.issues[0]?.path).toEqual(["rating"]);
      }
    }
  });

  it("rejects short, whitespace-only, overlong, NUL-byte comments, and unknown keys", () => {
    const nineChars = createBookingReviewSchema.safeParse({
      rating: 5,
      comment: "123456789",
    });
    expect(nineChars.success).toBe(false);
    if (!nineChars.success) {
      expect(nineChars.error.issues[0]?.path).toEqual(["comment"]);
    }

    const paddedNineChars = createBookingReviewSchema.safeParse({
      rating: 5,
      comment: "   123456789   ",
    });
    expect(paddedNineChars.success).toBe(false);

    const whitespaceOnly = createBookingReviewSchema.safeParse({
      rating: 4,
      comment: "            \n\t   ",
    });
    expect(whitespaceOnly.success).toBe(false);

    const overMax = createBookingReviewSchema.safeParse({
      rating: 4,
      comment: "a".repeat(MAX_REVIEW_COMMENT_LENGTH + 1),
    });
    expect(overMax.success).toBe(false);
    if (!overMax.success) {
      expect(overMax.error.issues[0]?.path).toEqual(["comment"]);
    }

    const withNullByte = createBookingReviewSchema.safeParse({
      rating: 5,
      comment: "Clean rooms\0and great host!",
    });
    expect(withNullByte.success).toBe(false);
    if (!withNullByte.success) {
      expect(withNullByte.error.issues[0]?.path).toEqual(["comment"]);
    }

    const withExtraKey = createBookingReviewSchema.safeParse({
      rating: 5,
      comment: "Spotless loft and warm welcome!",
      extra: true,
    });
    expect(withExtraKey.success).toBe(false);

    // 5 emoji = 10 UTF-16 code units but only 5 Unicode code points (PostgreSQL length() = 5 < 10).
    const fiveEmoji = createBookingReviewSchema.safeParse({
      rating: 5,
      comment: "🌟🌟🌟🌟🌟",
    });
    expect(fiveEmoji.success).toBe(false);
    if (!fiveEmoji.success) {
      expect(fiveEmoji.error.issues[0]?.path).toEqual(["comment"]);
    }

    const tenEmoji = createBookingReviewSchema.safeParse({
      rating: 5,
      comment: "🌟".repeat(MIN_REVIEW_COMMENT_LENGTH),
    });
    expect(tenEmoji.success).toBe(true);
  });
});

describe("replyToReviewSchema", () => {
  it("accepts trimmed replies from 1 to 1000 characters", () => {
    const minReply = replyToReviewSchema.safeParse({
      host_reply: "  A  ",
    });
    expect(minReply.success).toBe(true);
    if (minReply.success) {
      expect(minReply.data).toEqual({ host_reply: "A" });
    }

    const maxReply = replyToReviewSchema.safeParse({
      host_reply: `  ${"b".repeat(MAX_HOST_REPLY_LENGTH)}  `,
    });
    expect(maxReply.success).toBe(true);
    if (maxReply.success) {
      expect(maxReply.data.host_reply.length).toBe(MAX_HOST_REPLY_LENGTH);
    }
  });

  it("rejects empty, whitespace-only, overlong, NUL-byte replies, and unknown keys", () => {
    for (const invalidReply of [
      "",
      "   \n\t  ",
      "b".repeat(MAX_HOST_REPLY_LENGTH + 1),
      "Thanks\0for staying!",
      null,
      undefined,
      123,
    ]) {
      const result = replyToReviewSchema.safeParse({
        host_reply: invalidReply,
      });
      expect(result.success, `host_reply=${String(invalidReply)} should fail`).toBe(
        false,
      );
      if (!result.success) {
        expect(result.error.issues[0]?.path).toEqual(["host_reply"]);
      }
    }

    expect(
      replyToReviewSchema.safeParse({
        host_reply: "Thank you for visiting!",
        extra: "not-allowed",
      }).success,
    ).toBe(false);
  });
});

describe("hostReviewsQuerySchema", () => {
  it("accepts omitted, empty, or valid UUID listing_id filters", () => {
    const omitted = hostReviewsQuerySchema.safeParse({});
    expect(omitted.success).toBe(true);
    if (omitted.success) {
      expect(omitted.data).toEqual({ listing_id: undefined });
    }

    const blank = hostReviewsQuerySchema.safeParse({ listing_id: "   " });
    expect(blank.success).toBe(true);
    if (blank.success) {
      expect(blank.data).toEqual({ listing_id: undefined });
    }

    const valid = hostReviewsQuerySchema.safeParse({
      listing_id: VALID_LISTING_ID,
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data).toEqual({ listing_id: VALID_LISTING_ID });
    }
  });

  it("rejects non-UUID listing_id values", () => {
    for (const invalidId of ["not-a-uuid", "12345", 42]) {
      const result = hostReviewsQuerySchema.safeParse({
        listing_id: invalidId,
      });
      expect(result.success, `listing_id=${String(invalidId)} should fail`).toBe(
        false,
      );
      if (!result.success) {
        expect(result.error.issues[0]?.path).toEqual(["listing_id"]);
      }
    }
  });
});

interface OpenApiDocument {
  paths: Record<
    string,
    Record<
      string,
      {
        operationId?: string;
        tags?: string[];
        parameters?: Array<{ name: string; in: string; required?: boolean }>;
        security?: Array<Record<string, unknown>>;
        responses?: Record<string, unknown>;
      }
    >
  >;
  components: {
    securitySchemes: Record<string, unknown>;
    schemas: Record<
      string,
      {
        additionalProperties?: boolean;
        required?: string[];
        properties?: Record<string, unknown>;
      }
    >;
  };
}

describe("OpenAPI favorites and reviews contract parity", () => {
  it("defines all 5 new paths / 6 operations and 14 strict privacy-safe schemas in contracts/openapi.yaml", () => {
    const specPath = path.resolve(
      import.meta.dirname,
      "../../../../contracts/openapi.yaml",
    );
    const spec = YAML.parse(fs.readFileSync(specPath, "utf8")) as OpenApiDocument;

    const listFavoritesOp = spec.paths["/api/v1/favorites"]?.get;
    expect(listFavoritesOp?.operationId).toBe("listFavorites");
    expect(listFavoritesOp?.tags).toEqual(["Favorites"]);
    for (const status of ["200", "401"]) {
      expect(listFavoritesOp?.responses).toHaveProperty(status);
    }

    const addFavoriteOp = spec.paths["/api/v1/favorites/{listingId}"]?.put;
    expect(addFavoriteOp?.operationId).toBe("addFavorite");
    expect(addFavoriteOp?.tags).toEqual(["Favorites"]);
    for (const status of ["200", "400", "401", "404"]) {
      expect(addFavoriteOp?.responses).toHaveProperty(status);
    }

    const removeFavoriteOp = spec.paths["/api/v1/favorites/{listingId}"]?.delete;
    expect(removeFavoriteOp?.operationId).toBe("removeFavorite");
    expect(removeFavoriteOp?.tags).toEqual(["Favorites"]);
    for (const status of ["200", "400", "401"]) {
      expect(removeFavoriteOp?.responses).toHaveProperty(status);
    }

    const createReviewOp = spec.paths["/api/v1/bookings/{bookingId}/review"]?.post;
    expect(createReviewOp?.operationId).toBe("createBookingReview");
    expect(createReviewOp?.tags).toEqual(["Reviews"]);
    for (const status of ["201", "400", "401", "403", "404", "409"]) {
      expect(createReviewOp?.responses).toHaveProperty(status);
    }

    const replyReviewOp = spec.paths["/api/v1/reviews/{reviewId}/reply"]?.post;
    expect(replyReviewOp?.operationId).toBe("replyToReview");
    expect(replyReviewOp?.tags).toEqual(["Reviews"]);
    for (const status of ["200", "400", "401", "403", "404", "409"]) {
      expect(replyReviewOp?.responses).toHaveProperty(status);
    }

    const listHostReviewsOp = spec.paths["/api/v1/host/reviews"]?.get;
    expect(listHostReviewsOp?.operationId).toBe("listHostReviews");
    expect(listHostReviewsOp?.tags).toEqual(["Reviews"]);
    expect(
      (listHostReviewsOp?.parameters ?? []).map((p) => `${p.in}:${p.name}`),
    ).toEqual(["query:listing_id"]);
    for (const status of ["200", "400", "401"]) {
      expect(listHostReviewsOp?.responses).toHaveProperty(status);
    }

    // Verify all 6 new operations reference defined security schemes (bearerAuth + cookieAuth).
    for (const op of [
      listFavoritesOp,
      addFavoriteOp,
      removeFavoriteOp,
      createReviewOp,
      replyReviewOp,
      listHostReviewsOp,
    ]) {
      const schemeNames = (op?.security ?? []).flatMap((entry) =>
        Object.keys(entry),
      );
      expect(schemeNames).toEqual(["bearerAuth", "cookieAuth"]);
      for (const name of schemeNames) {
        expect(spec.components.securitySchemes).toHaveProperty(name);
      }
    }

    const newSchemas = [
      "ReviewAuthor",
      "ReviewItem",
      "HostReviewListingSummary",
      "HostReviewItem",
      "ListingRatingSummary",
      "CreateBookingReviewRequest",
      "CreateBookingReviewResponse",
      "ReplyToReviewRequest",
      "ReplyToReviewResponse",
      "HostReviewsResponse",
      "FavoriteItem",
      "FavoritesListResponse",
      "AddFavoriteResponse",
      "RemoveFavoriteResponse",
    ] as const;

    for (const name of newSchemas) {
      const schema = spec.components.schemas[name];
      expect(schema, `${name} must exist`).toBeDefined();
      expect(
        schema?.additionalProperties,
        `${name} must forbid additionalProperties`,
      ).toBe(false);
      const propKeys = Object.keys(schema?.properties ?? {});
      expect(schema?.required, `${name} required must match properties`).toEqual(
        propKeys,
      );
    }

    // Privacy guard: review & favorite DTOs must never expose private contact/address fields.
    const authorKeys = Object.keys(
      spec.components.schemas.ReviewAuthor?.properties ?? {},
    );
    expect(authorKeys).toEqual(["id", "full_name", "avatar_url"]);
    expect(authorKeys).not.toContain("email");
    expect(authorKeys).not.toContain("phone");

    const hostListingKeys = Object.keys(
      spec.components.schemas.HostReviewListingSummary?.properties ?? {},
    );
    expect(hostListingKeys).toEqual([
      "id",
      "title",
      "city",
      "neighborhood",
      "cover_photo_url",
    ]);
    expect(hostListingKeys).not.toContain("full_address");
    expect(hostListingKeys).not.toContain("check_in_instructions");
  });
});
