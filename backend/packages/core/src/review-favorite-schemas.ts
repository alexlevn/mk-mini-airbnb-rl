import { z } from "zod";

export const MIN_REVIEW_RATING = 1;
export const MAX_REVIEW_RATING = 5;
export const MIN_REVIEW_COMMENT_LENGTH = 10;
export const MAX_REVIEW_COMMENT_LENGTH = 1500;
export const MAX_HOST_REPLY_LENGTH = 1000;
export const PG_UNIQUE_VIOLATION_CODE = "23505";

// Reject NUL bytes early so PostgreSQL text columns never throw a 500 on malformed input.
const noNullByte = (value: string): boolean => !value.includes("\0");

// Count Unicode code points to match PostgreSQL length(text) and avoid 500 CHECK violations on surrogate pairs (e.g., 5 emoji = 10 UTF-16 code units).
const codePointLength = (value: string): number => Array.from(value).length;

function emptyStringToUndefined(value: unknown): unknown {
  if (typeof value === "string" && value.trim().length === 0) {
    return undefined;
  }
  return value;
}

export const reviewIdParamSchema = z
  .string()
  .uuid("Invalid review identifier.");

export const createBookingReviewSchema = z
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

export type CreateBookingReviewInput = z.infer<
  typeof createBookingReviewSchema
>;

export const replyToReviewSchema = z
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

export type ReplyToReviewInput = z.infer<typeof replyToReviewSchema>;

export const hostReviewsQuerySchema = z.object({
  listing_id: z.preprocess(
    emptyStringToUndefined,
    z
      .string({
        invalid_type_error: "Listing ID must be a UUID string.",
      })
      .uuid("Invalid listing identifier.")
      .optional(),
  ),
});

export type HostReviewsQueryInput = z.infer<typeof hostReviewsQuerySchema>;
