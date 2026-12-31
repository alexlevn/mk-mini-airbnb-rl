import { PG_UNIQUE_VIOLATION_CODE } from "@mini-airbnb/core";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { extractPgErrorCode, type Database } from "../client.js";
import {
  bookings,
  listingPhotos,
  listings,
  reviews,
  users,
  type ReviewRow,
} from "../schema.js";

const REVIEWS_BOOKING_UNIQUE_CONSTRAINT = "reviews_booking_id_unique";

export interface ReviewAuthorRecord {
  readonly id: string;
  readonly fullName: string;
  readonly avatarUrl: string | null;
}

export interface ReviewRecord {
  readonly review: ReviewRow;
  readonly guest: ReviewAuthorRecord;
}

export interface HostReviewListingSummaryRecord {
  readonly id: string;
  readonly title: string;
  readonly city: string;
  readonly neighborhood: string;
  readonly coverPhotoUrl: string | null;
}

export interface HostReviewRecord {
  readonly review: ReviewRow;
  readonly guest: ReviewAuthorRecord;
  readonly listing: HostReviewListingSummaryRecord;
}

export interface NewReviewHostNotificationRecord {
  readonly hostId: string;
  readonly hostEmail: string;
  readonly hostName: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly listingId: string;
  readonly rating: number;
  readonly comment: string;
}

export interface ListingRatingSummaryRecord {
  readonly listingId: string;
  readonly avgRating: number | null;
  readonly reviewCount: number;
}

export interface BookingGuestOwnerRecord {
  readonly bookingId: string;
  readonly guestId: string;
  readonly listingId: string;
}

export interface ReviewHostOwnerRecord {
  readonly reviewId: string;
  readonly hostId: string;
  readonly listingId: string;
}

export interface CreateBookingReviewDbInput {
  readonly bookingId: string;
  readonly guestId: string;
  readonly rating: number;
  readonly comment: string;
  readonly now?: Date;
}

export type CreateBookingReviewResult =
  | {
      readonly kind: "created";
      readonly review: ReviewRecord;
      readonly listingRating: ListingRatingSummaryRecord;
      readonly notification: NewReviewHostNotificationRecord;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "booking_not_completed" }
  | { readonly kind: "already_exists" };

export interface ReplyToReviewDbInput {
  readonly reviewId: string;
  readonly hostId: string;
  readonly hostReply: string;
  readonly now?: Date;
}

export type ReplyToReviewResult =
  | {
      readonly kind: "replied";
      readonly review: ReviewRecord;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "already_replied" };

export interface ListReviewsByHostIdInput {
  readonly hostId: string;
  readonly listingId?: string;
}

function assertValidDate(date: Date, label: string): void {
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`${label} must be a valid Date.`);
  }
}

function mapNullableText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function extractPgConstraintName(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) {
    return undefined;
  }
  const record = err as { readonly constraint?: unknown; readonly cause?: unknown };
  if (typeof record.cause === "object" && record.cause !== null) {
    const cause = record.cause as { readonly constraint?: unknown };
    if (typeof cause.constraint === "string") {
      return cause.constraint;
    }
  }
  return typeof record.constraint === "string" ? record.constraint : undefined;
}

function isReviewsBookingUniqueViolation(err: unknown): boolean {
  if (extractPgErrorCode(err) !== PG_UNIQUE_VIOLATION_CODE) {
    return false;
  }
  const constraint = extractPgConstraintName(err);
  return constraint === undefined || constraint === REVIEWS_BOOKING_UNIQUE_CONSTRAINT;
}

async function fetchCoverPhotoUrlsByListingIds(
  db: Database,
  listingIds: readonly string[],
): Promise<Map<string, string>> {
  const coverByListingId = new Map<string, string>();
  if (listingIds.length === 0) {
    return coverByListingId;
  }

  const uniqueListingIds = Array.from(new Set(listingIds));
  const photos = await db
    .select({
      listingId: listingPhotos.listingId,
      url: listingPhotos.url,
    })
    .from(listingPhotos)
    .where(inArray(listingPhotos.listingId, uniqueListingIds))
    .orderBy(
      asc(listingPhotos.sortOrder),
      asc(listingPhotos.createdAt),
      asc(listingPhotos.id),
    );

  for (const photo of photos) {
    if (!coverByListingId.has(photo.listingId)) {
      coverByListingId.set(photo.listingId, photo.url);
    }
  }

  return coverByListingId;
}

export async function findBookingGuestOwner(
  db: Database,
  bookingId: string,
): Promise<BookingGuestOwnerRecord | null> {
  const [row] = await db
    .select({
      bookingId: bookings.id,
      guestId: bookings.guestId,
      listingId: bookings.listingId,
    })
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .limit(1);

  return row ?? null;
}

export async function findReviewHostOwner(
  db: Database,
  reviewId: string,
): Promise<ReviewHostOwnerRecord | null> {
  const [row] = await db
    .select({
      reviewId: reviews.id,
      hostId: listings.hostId,
      listingId: reviews.listingId,
    })
    .from(reviews)
    .innerJoin(listings, eq(reviews.listingId, listings.id))
    .where(eq(reviews.id, reviewId))
    .limit(1);

  return row ?? null;
}

export async function createBookingReview(
  db: Database,
  input: CreateBookingReviewDbInput,
): Promise<CreateBookingReviewResult> {
  const effectiveNow = input.now ?? new Date();
  assertValidDate(effectiveNow, "Review timestamp");
  const trimmedComment = input.comment.trim();

  const [initialBooking] = await db
    .select({
      id: bookings.id,
      listingId: bookings.listingId,
      guestId: bookings.guestId,
    })
    .from(bookings)
    .where(eq(bookings.id, input.bookingId))
    .limit(1);

  if (!initialBooking) {
    return { kind: "not_found" };
  }

  // Reject non-owners before acquiring the listing FOR UPDATE lock to avoid lock contention.
  if (initialBooking.guestId !== input.guestId) {
    return { kind: "forbidden" };
  }

  try {
    return await db.transaction(async (tx) => {
      // Lock the listing row first to match the system-wide lock ordering and serialize avg_rating recalculation.
      const [listing] = await tx
        .select({
          id: listings.id,
          hostId: listings.hostId,
          title: listings.title,
        })
        .from(listings)
        .where(eq(listings.id, initialBooking.listingId))
        .for("update");

      if (!listing) {
        return { kind: "not_found" };
      }

      const [booking] = await tx
        .select({
          id: bookings.id,
          listingId: bookings.listingId,
          guestId: bookings.guestId,
          status: bookings.status,
        })
        .from(bookings)
        .where(eq(bookings.id, input.bookingId))
        .limit(1);

      if (!booking || booking.listingId !== listing.id) {
        return { kind: "not_found" };
      }

      if (booking.guestId !== input.guestId) {
        return { kind: "forbidden" };
      }

      if (booking.status !== "completed") {
        return { kind: "booking_not_completed" };
      }

      const [existingReview] = await tx
        .select({ id: reviews.id })
        .from(reviews)
        .where(eq(reviews.bookingId, booking.id))
        .limit(1);

      if (existingReview) {
        return { kind: "already_exists" };
      }

      const [insertedReview] = await tx
        .insert(reviews)
        .values({
          bookingId: booking.id,
          listingId: listing.id,
          guestId: booking.guestId,
          rating: input.rating,
          comment: trimmedComment,
          createdAt: effectiveNow,
        })
        .returning();

      if (!insertedReview) {
        throw new Error("Failed to insert booking review.");
      }

      const [aggregate] = await tx
        .select({
          reviewCount: sql<number>`COUNT(*)::int`.mapWith(Number),
          avgRatingText: sql<string | null>`ROUND(AVG(${reviews.rating})::numeric, 2)::text`.mapWith(
            mapNullableText,
          ),
        })
        .from(reviews)
        .where(eq(reviews.listingId, listing.id));

      const reviewCount = aggregate?.reviewCount ?? 0;
      const avgRatingText = aggregate?.avgRatingText ?? null;

      await tx
        .update(listings)
        .set({
          avgRating: avgRatingText,
          reviewCount,
          updatedAt: effectiveNow,
        })
        .where(eq(listings.id, listing.id));

      const [guest] = await tx
        .select({
          id: users.id,
          fullName: users.fullName,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(eq(users.id, insertedReview.guestId))
        .limit(1);

      if (!guest) {
        throw new Error("Review guest user record not found.");
      }

      const [host] = await tx
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
        })
        .from(users)
        .where(eq(users.id, listing.hostId))
        .limit(1);

      if (!host) {
        throw new Error("Listing host user record not found.");
      }

      const avgRating = avgRatingText === null ? null : Number(avgRatingText);

      return {
        kind: "created",
        review: {
          review: insertedReview,
          guest,
        },
        listingRating: {
          listingId: listing.id,
          avgRating,
          reviewCount,
        },
        notification: {
          hostId: host.id,
          hostEmail: host.email,
          hostName: host.fullName,
          guestName: guest.fullName,
          listingTitle: listing.title,
          listingId: listing.id,
          rating: insertedReview.rating,
          comment: insertedReview.comment,
        },
      };
    });
  } catch (err) {
    // Catch unique violation outside the transaction so Drizzle cleanly rolls back aborted SQL state.
    if (isReviewsBookingUniqueViolation(err)) {
      return { kind: "already_exists" };
    }
    throw err;
  }
}

export async function replyToReview(
  db: Database,
  input: ReplyToReviewDbInput,
): Promise<ReplyToReviewResult> {
  const effectiveNow = input.now ?? new Date();
  assertValidDate(effectiveNow, "Host reply timestamp");
  const trimmedReply = input.hostReply.trim();

  const [target] = await db
    .select({
      reviewId: reviews.id,
      hostId: listings.hostId,
    })
    .from(reviews)
    .innerJoin(listings, eq(reviews.listingId, listings.id))
    .where(eq(reviews.id, input.reviewId))
    .limit(1);

  if (!target) {
    return { kind: "not_found" };
  }

  if (target.hostId !== input.hostId) {
    return { kind: "forbidden" };
  }

  const [updated] = await db
    .update(reviews)
    .set({
      hostReply: trimmedReply,
      hostRepliedAt: effectiveNow,
    })
    .where(and(eq(reviews.id, input.reviewId), isNull(reviews.hostReply)))
    .returning();

  if (!updated) {
    return { kind: "already_replied" };
  }

  const [guest] = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(eq(users.id, updated.guestId))
    .limit(1);

  if (!guest) {
    throw new Error("Review guest user record not found.");
  }

  return {
    kind: "replied",
    review: {
      review: updated,
      guest,
    },
  };
}

export async function listReviewsByListingId(
  db: Database,
  listingId: string,
): Promise<ReviewRecord[]> {
  return db
    .select({
      review: reviews,
      guest: {
        id: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
      },
    })
    .from(reviews)
    .innerJoin(users, eq(reviews.guestId, users.id))
    .where(eq(reviews.listingId, listingId))
    .orderBy(desc(reviews.createdAt), desc(reviews.id));
}

export async function listReviewsByHostId(
  db: Database,
  input: ListReviewsByHostIdInput,
): Promise<HostReviewRecord[]> {
  const whereClause =
    input.listingId === undefined
      ? eq(listings.hostId, input.hostId)
      : and(
          eq(listings.hostId, input.hostId),
          eq(reviews.listingId, input.listingId),
        );

  const rows = await db
    .select({
      review: reviews,
      guest: {
        id: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
      },
      listing: {
        id: listings.id,
        title: listings.title,
        city: listings.city,
        neighborhood: listings.neighborhood,
      },
    })
    .from(reviews)
    .innerJoin(listings, eq(reviews.listingId, listings.id))
    .innerJoin(users, eq(reviews.guestId, users.id))
    .where(whereClause)
    .orderBy(desc(reviews.createdAt), desc(reviews.id));

  if (rows.length === 0) {
    return [];
  }

  const coverByListingId = await fetchCoverPhotoUrlsByListingIds(
    db,
    rows.map((row) => row.listing.id),
  );

  return rows.map((row) => ({
    review: row.review,
    guest: row.guest,
    listing: {
      ...row.listing,
      coverPhotoUrl: coverByListingId.get(row.listing.id) ?? null,
    },
  }));
}

export async function findReviewByBookingId(
  db: Database,
  bookingId: string,
): Promise<ReviewRecord | null> {
  const [row] = await db
    .select({
      review: reviews,
      guest: {
        id: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
      },
    })
    .from(reviews)
    .innerJoin(users, eq(reviews.guestId, users.id))
    .where(eq(reviews.bookingId, bookingId))
    .limit(1);

  return row ?? null;
}

export async function findReviewedBookingIds(
  db: Database,
  bookingIds: readonly string[],
): Promise<Set<string>> {
  if (bookingIds.length === 0) {
    return new Set<string>();
  }

  const uniqueBookingIds = Array.from(new Set(bookingIds));
  const rows = await db
    .select({ bookingId: reviews.bookingId })
    .from(reviews)
    .where(inArray(reviews.bookingId, uniqueBookingIds));

  return new Set(rows.map((row) => row.bookingId));
}
