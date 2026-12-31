import { Hono, type Context } from "hono";
import {
  bookingIdParamSchema,
  createBookingReviewSchema,
  hostReviewsQuerySchema,
  replyToReviewSchema,
  reviewIdParamSchema,
  type NotificationService,
} from "@mini-airbnb/core";
import {
  createBookingReview,
  findBookingGuestOwner,
  findReviewHostOwner,
  listReviewsByHostId,
  replyToReview,
  type DbInstance,
  type HostReviewListingSummaryRecord,
  type HostReviewRecord,
  type ListingRatingSummaryRecord,
  type ReviewAuthorRecord,
  type ReviewRecord,
} from "@mini-airbnb/db";
import { parseBody, type ParseBodyResult } from "../lib/parse-body.js";
import { requireUser, type AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";

export interface ReviewAuthorDto {
  readonly id: string;
  readonly full_name: string;
  readonly avatar_url: string | null;
}

export interface ReviewItemDto {
  readonly id: string;
  readonly booking_id: string;
  readonly listing_id: string;
  readonly guest_id: string;
  readonly rating: number;
  readonly comment: string;
  readonly host_reply: string | null;
  readonly host_replied_at: string | null;
  readonly created_at: string;
  readonly guest: ReviewAuthorDto;
}

export interface HostReviewListingSummaryDto {
  readonly id: string;
  readonly title: string;
  readonly city: string;
  readonly neighborhood: string;
  readonly cover_photo_url: string | null;
}

export interface HostReviewItemDto extends ReviewItemDto {
  readonly listing: HostReviewListingSummaryDto;
}

export interface ListingRatingSummaryDto {
  readonly listing_id: string;
  readonly avg_rating: number | null;
  readonly review_count: number;
}

export interface CreateBookingReviewResponseDto {
  readonly review: ReviewItemDto;
  readonly listing_rating: ListingRatingSummaryDto;
}

export interface ReplyToReviewResponseDto {
  readonly review: ReviewItemDto;
}

export interface HostReviewsResponseDto {
  readonly reviews: HostReviewItemDto[];
}

export interface BookingReviewRouteDeps {
  readonly db: DbInstance;
  readonly notificationService: NotificationService;
  readonly now?: () => Date;
}

export interface ReviewReplyRouteDeps {
  readonly db: DbInstance;
  readonly now?: () => Date;
}

export interface HostReviewRouteDeps {
  readonly db: DbInstance;
}

// Explicitly project public author fields so email and phone never leak in review payloads.
export function toReviewAuthorDto(author: ReviewAuthorRecord): ReviewAuthorDto {
  return {
    id: author.id,
    full_name: author.fullName,
    avatar_url: author.avatarUrl,
  };
}

export function toReviewItemDto(record: ReviewRecord): ReviewItemDto {
  const { review } = record;
  return {
    id: review.id,
    booking_id: review.bookingId,
    listing_id: review.listingId,
    guest_id: review.guestId,
    rating: review.rating,
    comment: review.comment,
    host_reply: review.hostReply,
    host_replied_at: review.hostRepliedAt ? review.hostRepliedAt.toISOString() : null,
    created_at: review.createdAt.toISOString(),
    guest: toReviewAuthorDto(record.guest),
  };
}

// Explicitly project public listing summary fields so full_address and check_in_instructions stay absent.
export function toHostReviewListingSummaryDto(
  listing: HostReviewListingSummaryRecord,
): HostReviewListingSummaryDto {
  return {
    id: listing.id,
    title: listing.title,
    city: listing.city,
    neighborhood: listing.neighborhood,
    cover_photo_url: listing.coverPhotoUrl,
  };
}

export function toHostReviewItemDto(record: HostReviewRecord): HostReviewItemDto {
  return {
    ...toReviewItemDto({
      review: record.review,
      guest: record.guest,
    }),
    listing: toHostReviewListingSummaryDto(record.listing),
  };
}

export function toListingRatingSummaryDto(
  summary: ListingRatingSummaryRecord,
): ListingRatingSummaryDto {
  return {
    listing_id: summary.listingId,
    avg_rating: summary.avgRating,
    review_count: summary.reviewCount,
  };
}

function mapParseBodyError<T>(
  c: Context<AppEnv>,
  result: Extract<ParseBodyResult<T>, { readonly ok: false }>,
): Response {
  if (result.reason === "too_large") {
    return jsonError(c, 413, "PAYLOAD_TOO_LARGE", result.message, {});
  }
  return jsonError(c, 400, "VALIDATION_ERROR", result.message, result.details ?? {});
}

function parseBookingIdParam(
  c: Context<AppEnv>,
): { readonly ok: true; readonly id: string } | { readonly ok: false; readonly response: Response } {
  const parsed = bookingIdParamSchema.safeParse(c.req.param("bookingId"));
  if (!parsed.success) {
    return {
      ok: false,
      response: jsonError(c, 400, "VALIDATION_ERROR", "Invalid booking identifier.", {
        issues: parsed.error.issues.map((issue) => ({
          path: "bookingId",
          message: issue.message,
        })),
      }),
    };
  }
  return { ok: true, id: parsed.data };
}

function parseReviewIdParam(
  c: Context<AppEnv>,
): { readonly ok: true; readonly id: string } | { readonly ok: false; readonly response: Response } {
  const parsed = reviewIdParamSchema.safeParse(c.req.param("reviewId"));
  if (!parsed.success) {
    return {
      ok: false,
      response: jsonError(c, 400, "VALIDATION_ERROR", "Invalid review identifier.", {
        issues: parsed.error.issues.map((issue) => ({
          path: "reviewId",
          message: issue.message,
        })),
      }),
    };
  }
  return { ok: true, id: parsed.data };
}

export function bookingReviewRoutes(deps: BookingReviewRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const getNow = deps.now ?? (() => new Date());

  router.use("*", async (c, next) => {
    // Set before and after next() so error responses built by app.onError also carry no-store.
    c.header("Cache-Control", "no-store");
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.post("/:bookingId/review", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const bookingId = parseBookingIdParam(c);
    if (!bookingId.ok) {
      return bookingId.response;
    }

    const owner = await findBookingGuestOwner(deps.db, bookingId.id);
    if (!owner) {
      return jsonError(c, 404, "NOT_FOUND", "Booking not found.", {});
    }

    // Check ownership before parsing body so unauthorized callers always receive 403.
    if (owner.guestId !== authUser.id) {
      return jsonError(c, 403, "FORBIDDEN", "Only the booking guest can review this stay.", {});
    }

    const parsed = await parseBody(c.req.raw, createBookingReviewSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const now = getNow();
    const result = await createBookingReview(deps.db, {
      bookingId: bookingId.id,
      guestId: authUser.id,
      rating: parsed.data.rating,
      comment: parsed.data.comment,
      now,
    });

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Booking not found.", {});
      case "forbidden":
        return jsonError(c, 403, "FORBIDDEN", "Only the booking guest can review this stay.", {});
      case "booking_not_completed":
        return jsonError(
          c,
          409,
          "BOOKING_NOT_COMPLETED",
          "Only completed stays can be reviewed.",
          {},
        );
      case "already_exists":
        return jsonError(
          c,
          409,
          "REVIEW_ALREADY_EXISTS",
          "A review has already been submitted for this booking.",
          {},
        );
      case "created": {
        const { notification } = result;
        await deps.notificationService.dispatch({
          type: "new_review",
          recipientUserId: notification.hostId,
          recipientEmail: notification.hostEmail,
          hostName: notification.hostName,
          guestName: notification.guestName,
          listingTitle: notification.listingTitle,
          listingId: notification.listingId,
          rating: notification.rating,
          comment: notification.comment,
          createdAt: now,
        });

        const response: CreateBookingReviewResponseDto = {
          review: toReviewItemDto(result.review),
          listing_rating: toListingRatingSummaryDto(result.listingRating),
        };
        return c.json(response, 201);
      }
    }
  });

  return router;
}

export function reviewReplyRoutes(deps: ReviewReplyRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const getNow = deps.now ?? (() => new Date());

  router.use("*", async (c, next) => {
    // Set before and after next() so error responses built by app.onError also carry no-store.
    c.header("Cache-Control", "no-store");
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.post("/:reviewId/reply", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const reviewId = parseReviewIdParam(c);
    if (!reviewId.ok) {
      return reviewId.response;
    }

    const owner = await findReviewHostOwner(deps.db, reviewId.id);
    if (!owner) {
      return jsonError(c, 404, "NOT_FOUND", "Review not found.", {});
    }

    // Check ownership before parsing body so unauthorized callers always receive 403.
    if (owner.hostId !== authUser.id) {
      return jsonError(c, 403, "FORBIDDEN", "Only the listing host can reply to this review.", {});
    }

    const parsed = await parseBody(c.req.raw, replyToReviewSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const result = await replyToReview(deps.db, {
      reviewId: reviewId.id,
      hostId: authUser.id,
      hostReply: parsed.data.host_reply,
      now: getNow(),
    });

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Review not found.", {});
      case "forbidden":
        return jsonError(
          c,
          403,
          "FORBIDDEN",
          "Only the listing host can reply to this review.",
          {},
        );
      case "already_replied":
        return jsonError(
          c,
          409,
          "HOST_REPLY_ALREADY_EXISTS",
          "A host reply has already been published for this review.",
          {},
        );
      case "replied": {
        const response: ReplyToReviewResponseDto = {
          review: toReviewItemDto(result.review),
        };
        return c.json(response, 200);
      }
    }
  });

  return router;
}

export function hostReviewRoutes(deps: HostReviewRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.use("*", async (c, next) => {
    // Set before and after next() so error responses built by app.onError also carry no-store.
    c.header("Cache-Control", "no-store");
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.get("/", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const parsedQuery = hostReviewsQuerySchema.safeParse({
      listing_id: c.req.query("listing_id"),
    });
    if (!parsedQuery.success) {
      return jsonError(c, 400, "VALIDATION_ERROR", "Invalid host reviews filter.", {
        issues: parsedQuery.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const rows = await listReviewsByHostId(deps.db, {
      hostId: authUser.id,
      listingId: parsedQuery.data.listing_id,
    });

    const response: HostReviewsResponseDto = {
      reviews: rows.map(toHostReviewItemDto),
    };
    return c.json(response, 200);
  });

  return router;
}
