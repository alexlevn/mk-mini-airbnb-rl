import { Hono, type Context } from "hono";
import {
  bookingIdParamSchema,
  createBookingRequestSchema,
  guestCancelBookingSchema,
  guestTripsQuerySchema,
  type BookingCancelledEmailParams,
  type BookingExpiredEmailParams,
  type BookingRequestEmailParams,
  type BookingStatus,
  type CancelPenaltyType,
  type CancellableGuestBookingStatus,
  type CancellationPolicy,
  type NotificationService,
  type PropertyType,
} from "@mini-airbnb/core";
import {
  cancelGuestBooking,
  createBookingRequest,
  findGuestBookingDetailById,
  findReviewByBookingId,
  findReviewedBookingIds,
  getGuestBookingCancelPreview,
  listGuestBookings,
  type BookingHostSummaryRecord,
  type BookingListingSummaryRecord,
  type ConfirmedDatesProvider,
  type DbInstance,
  type GuestBookingCancelPreviewRecord,
  type GuestBookingDetailRecord,
  type GuestBookingSummaryRecord,
} from "@mini-airbnb/db";
import { parseBody, parseOptionalBody, type ParseBodyResult } from "../lib/parse-body.js";
import { requireUser, type AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";
import type { PublicListingHostDto } from "./listings.js";
import { toReviewItemDto, type ReviewItemDto } from "./reviews.js";

export type SendBookingRequestEmailFn = (params: BookingRequestEmailParams) => Promise<void>;
export type SendBookingCancelledEmailFn = (params: BookingCancelledEmailParams) => Promise<void>;
export type SendBookingExpiredEmailFn = (params: BookingExpiredEmailParams) => Promise<void>;

export interface BookingListingSummaryDto {
  readonly id: string;
  readonly title: string;
  readonly property_type: PropertyType;
  readonly city: string;
  readonly neighborhood: string;
  readonly cover_photo_url: string | null;
}

export interface GuestBookingSummaryDto {
  readonly id: string;
  readonly listing_id: string;
  readonly guest_id: string;
  readonly check_in: string;
  readonly check_out: string;
  readonly nights: number;
  readonly guests_count: number;
  readonly nightly_price_snapshot_cents: number;
  readonly cleaning_fee_snapshot_cents: number;
  readonly total_price_cents: number;
  readonly cancellation_policy_snapshot: CancellationPolicy;
  readonly status: BookingStatus;
  readonly expires_at: string;
  readonly created_at: string;
  readonly listing: BookingListingSummaryDto;
  readonly host: PublicListingHostDto;
  readonly has_review: boolean;
}

export interface GuestBookingDetailDto extends GuestBookingSummaryDto {
  readonly guest_note: string | null;
  readonly host_decline_reason: string | null;
  readonly cancel_reason: string | null;
  readonly cancel_penalty_type: CancelPenaltyType | null;
  readonly cancel_penalty_cents: number | null;
  readonly confirmed_at: string | null;
  readonly cancelled_at: string | null;
  readonly updated_at: string;
  readonly review: ReviewItemDto | null;
  readonly full_address?: string;
  readonly check_in_instructions?: string | null;
}

export interface BookingRequestResponseDto {
  readonly booking: GuestBookingDetailDto;
}

export interface GuestTripsResponseDto {
  readonly trips: GuestBookingSummaryDto[];
}

export interface CancelBookingPreviewDto {
  readonly booking_id: string;
  readonly status: CancellableGuestBookingStatus;
  readonly cancellation_policy: CancellationPolicy;
  readonly cancel_penalty_type: CancelPenaltyType;
  readonly cancel_penalty_cents: number;
  readonly total_price_cents: number;
  readonly nightly_price_snapshot_cents: number;
  readonly free_cancel_deadline: string | null;
  readonly evaluated_at: string;
}

export interface CancelBookingPreviewResponseDto {
  readonly preview: CancelBookingPreviewDto;
}

export interface BookingRouteDeps {
  readonly db: DbInstance;
  readonly notificationService: NotificationService;
  readonly confirmedDatesProvider?: ConfirmedDatesProvider;
  readonly now?: () => Date;
}

// Explicitly project only public stay and host fields so private address, instructions, email,
// and phone are structurally absent from pending booking and trip payloads (AC-P0-4.3).
export function toBookingListingSummaryDto(
  listing: BookingListingSummaryRecord,
): BookingListingSummaryDto {
  return {
    id: listing.id,
    title: listing.title,
    property_type: listing.propertyType,
    city: listing.city,
    neighborhood: listing.neighborhood,
    cover_photo_url: listing.coverPhotoUrl,
  };
}

function toBookingHostDto(host: BookingHostSummaryRecord): PublicListingHostDto {
  return {
    id: host.id,
    full_name: host.fullName,
    avatar_url: host.avatarUrl,
  };
}

export function toGuestBookingSummaryDto(
  record: GuestBookingSummaryRecord,
  hasReview = false,
): GuestBookingSummaryDto {
  const { booking } = record;
  return {
    id: booking.id,
    listing_id: booking.listingId,
    guest_id: booking.guestId,
    check_in: booking.checkIn,
    check_out: booking.checkOut,
    nights: booking.nights,
    guests_count: booking.guestsCount,
    nightly_price_snapshot_cents: booking.nightlyPriceSnapshotCents,
    cleaning_fee_snapshot_cents: booking.cleaningFeeSnapshotCents,
    total_price_cents: booking.totalPriceCents,
    cancellation_policy_snapshot: booking.cancellationPolicySnapshot,
    status: booking.status,
    expires_at: booking.expiresAt.toISOString(),
    created_at: booking.createdAt.toISOString(),
    listing: toBookingListingSummaryDto(record.listing),
    host: toBookingHostDto(record.host),
    has_review: hasReview,
  };
}

export function toGuestBookingDetailDto(
  record: GuestBookingDetailRecord,
  review: ReviewItemDto | null = null,
): GuestBookingDetailDto {
  const { booking } = record;
  const base: GuestBookingDetailDto = {
    ...toGuestBookingSummaryDto(record, review !== null),
    guest_note: booking.guestNote,
    host_decline_reason: booking.hostDeclineReason,
    cancel_reason: booking.cancelReason,
    cancel_penalty_type: booking.cancelPenaltyType,
    cancel_penalty_cents: booking.cancelPenaltyCents,
    confirmed_at: booking.confirmedAt ? booking.confirmedAt.toISOString() : null,
    cancelled_at: booking.cancelledAt ? booking.cancelledAt.toISOString() : null,
    updated_at: booking.updatedAt.toISOString(),
    review,
  };

  // Omit private access keys entirely unless unlocked by confirmed/completed status.
  if (record.privateAccess !== null) {
    return {
      ...base,
      full_address: record.privateAccess.fullAddress,
      check_in_instructions: record.privateAccess.checkInInstructions,
    };
  }

  return base;
}

export function toCancelBookingPreviewDto(
  record: GuestBookingCancelPreviewRecord,
): CancelBookingPreviewDto {
  return {
    booking_id: record.bookingId,
    status: record.status,
    cancellation_policy: record.cancellationPolicy,
    cancel_penalty_type: record.cancelPenaltyType,
    cancel_penalty_cents: record.cancelPenaltyCents,
    total_price_cents: record.totalPriceCents,
    nightly_price_snapshot_cents: record.nightlyPriceSnapshotCents,
    free_cancel_deadline: record.freeCancelDeadline
      ? record.freeCancelDeadline.toISOString()
      : null,
    evaluated_at: record.evaluatedAt.toISOString(),
  };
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

function mapParseBodyError<T>(
  c: Context<AppEnv>,
  result: Extract<ParseBodyResult<T>, { readonly ok: false }>,
): Response {
  if (result.reason === "too_large") {
    return jsonError(c, 413, "PAYLOAD_TOO_LARGE", result.message, {});
  }
  return jsonError(c, 400, "VALIDATION_ERROR", result.message, result.details ?? {});
}

export function bookingRoutes(deps: BookingRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const getNow = deps.now ?? (() => new Date());

  router.use("*", async (c, next) => {
    // Set before and after next() so error responses built by app.onError also carry no-store.
    c.header("Cache-Control", "no-store");
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.post("/", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const parsed = await parseBody(c.req.raw, createBookingRequestSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const now = getNow();
    const result = await createBookingRequest(
      deps.db,
      {
        listingId: parsed.data.listing_id,
        guestId: authUser.id,
        checkIn: parsed.data.check_in,
        checkOut: parsed.data.check_out,
        guestsCount: parsed.data.guests_count,
        guestNote: parsed.data.guest_note ?? null,
        now,
      },
      deps.confirmedDatesProvider,
    );

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
      case "self_booking":
        return jsonError(
          c,
          403,
          "SELF_BOOKING_NOT_ALLOWED",
          "Hosts cannot book their own listing.",
          {},
        );
      case "not_bookable":
        return jsonError(
          c,
          400,
          "LISTING_NOT_BOOKABLE",
          "This listing is not currently accepting booking requests.",
          { status: result.status },
        );
      case "check_in_in_past":
        return jsonError(
          c,
          400,
          "CHECK_IN_IN_THE_PAST",
          "Check-in date must be in the future (UTC).",
          {},
        );
      case "below_min_nights":
        return jsonError(
          c,
          400,
          "BELOW_MIN_NIGHTS",
          `Minimum stay is ${result.minNights} ${result.minNights === 1 ? "night" : "nights"}.`,
          { min_nights: result.minNights, nights: result.nights },
        );
      case "exceeds_max_guests":
        return jsonError(
          c,
          400,
          "EXCEEDS_MAX_GUESTS",
          `This listing accommodates at most ${result.maxGuests} ${result.maxGuests === 1 ? "guest" : "guests"}.`,
          { max_guests: result.maxGuests, guests_count: result.guestsCount },
        );
      case "dates_unavailable":
        return jsonError(
          c,
          409,
          "BOOKING_DATES_UNAVAILABLE",
          "Selected dates are no longer available.",
          { unavailable_dates: result.unavailableDates },
        );
      case "created": {
        const { booking, listing, host } = result.booking;
        await deps.notificationService.dispatch({
          type: "booking_requested",
          recipientUserId: host.id,
          recipientEmail: result.hostEmail,
          hostName: host.fullName,
          guestName: result.guestName,
          listingTitle: listing.title,
          bookingId: booking.id,
          checkIn: booking.checkIn,
          checkOut: booking.checkOut,
          nights: booking.nights,
          guestsCount: booking.guestsCount,
          totalPriceCents: booking.totalPriceCents,
          guestNote: booking.guestNote,
          expiresAt: booking.expiresAt,
          createdAt: now,
        });

        const response: BookingRequestResponseDto = {
          booking: toGuestBookingDetailDto(result.booking),
        };
        return c.json(response, 201);
      }
    }
  });

  // Register static /trips before /:bookingId so "trips" is never captured as a booking UUID.
  router.get("/trips", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const parsedQuery = guestTripsQuerySchema.safeParse({
      status: c.req.query("status"),
      group: c.req.query("group"),
    });
    if (!parsedQuery.success) {
      return jsonError(c, 400, "VALIDATION_ERROR", "Invalid booking filter.", {
        issues: parsedQuery.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const rows = await listGuestBookings(deps.db, authUser.id, parsedQuery.data);
    const reviewedBookingIds = await findReviewedBookingIds(
      deps.db,
      rows.map((row) => row.booking.id),
    );
    const response: GuestTripsResponseDto = {
      trips: rows.map((row) =>
        toGuestBookingSummaryDto(row, reviewedBookingIds.has(row.booking.id)),
      ),
    };
    return c.json(response, 200);
  });

  router.get("/:bookingId", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const bookingId = parseBookingIdParam(c);
    if (!bookingId.ok) {
      return bookingId.response;
    }

    const record = await findGuestBookingDetailById(deps.db, bookingId.id);
    if (!record) {
      return jsonError(c, 404, "NOT_FOUND", "Booking not found.", {});
    }

    if (record.booking.guestId !== authUser.id) {
      return jsonError(c, 403, "FORBIDDEN", "You do not have permission to view this booking.", {});
    }

    const reviewRecord = await findReviewByBookingId(deps.db, record.booking.id);
    const response: BookingRequestResponseDto = {
      booking: toGuestBookingDetailDto(
        record,
        reviewRecord ? toReviewItemDto(reviewRecord) : null,
      ),
    };
    return c.json(response, 200);
  });

  router.get("/:bookingId/cancel-preview", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const bookingId = parseBookingIdParam(c);
    if (!bookingId.ok) {
      return bookingId.response;
    }

    const result = await getGuestBookingCancelPreview(deps.db, {
      bookingId: bookingId.id,
      guestId: authUser.id,
      now: getNow(),
    });

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Booking not found.", {});
      case "forbidden":
        return jsonError(
          c,
          403,
          "FORBIDDEN",
          "You do not have permission to manage this booking.",
          {},
        );
      case "expired":
        return jsonError(c, 409, "BOOKING_EXPIRED", "This booking request has expired.", {});
      case "invalid_state":
        return jsonError(
          c,
          409,
          "BOOKING_INVALID_STATE",
          "Only pending or confirmed bookings can be cancelled.",
          { status: result.status },
        );
      case "preview": {
        const response: CancelBookingPreviewResponseDto = {
          preview: toCancelBookingPreviewDto(result.preview),
        };
        return c.json(response, 200);
      }
    }
  });

  router.post("/:bookingId/cancel", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const bookingId = parseBookingIdParam(c);
    if (!bookingId.ok) {
      return bookingId.response;
    }

    const parsedBody = await parseOptionalBody(c.req.raw, guestCancelBookingSchema);
    if (!parsedBody.ok) {
      return mapParseBodyError(c, parsedBody);
    }

    const now = getNow();
    const result = await cancelGuestBooking(deps.db, {
      bookingId: bookingId.id,
      guestId: authUser.id,
      reason: parsedBody.data.cancel_reason ?? null,
      now,
    });

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Booking not found.", {});
      case "forbidden":
        return jsonError(
          c,
          403,
          "FORBIDDEN",
          "You do not have permission to manage this booking.",
          {},
        );
      case "expired": {
        if (result.expiredNotification !== null) {
          const notification = result.expiredNotification;
          await deps.notificationService.dispatch({
            type: "booking_expired",
            recipientUserId: notification.guestId,
            recipientEmail: notification.guestEmail,
            guestName: notification.guestName,
            listingTitle: notification.listingTitle,
            bookingId: notification.bookingId,
            checkIn: notification.checkIn,
            checkOut: notification.checkOut,
            nights: notification.nights,
            expiresAt: notification.expiresAt,
            createdAt: now,
          });
        }
        return jsonError(c, 409, "BOOKING_EXPIRED", "This booking request has expired.", {});
      }
      case "invalid_state":
        return jsonError(
          c,
          409,
          "BOOKING_INVALID_STATE",
          "Only pending or confirmed bookings can be cancelled.",
          { status: result.status },
        );
      case "cancelled": {
        const notification = result.cancelledNotification;
        await deps.notificationService.dispatch({
          type: "booking_cancelled",
          recipientUserId: notification.hostId,
          recipientEmail: notification.hostEmail,
          recipientName: notification.hostName,
          actorName: notification.guestName,
          cancelledBy: "guest",
          listingTitle: notification.listingTitle,
          bookingId: notification.bookingId,
          checkIn: notification.checkIn,
          checkOut: notification.checkOut,
          nights: notification.nights,
          cancelReason: notification.cancelReason,
          cancelPenaltyType: notification.cancelPenaltyType,
          cancelPenaltyCents: notification.cancelPenaltyCents,
          createdAt: now,
        });

        const response: BookingRequestResponseDto = {
          booking: toGuestBookingDetailDto(result.booking),
        };
        return c.json(response, 200);
      }
    }
  });

  return router;
}
