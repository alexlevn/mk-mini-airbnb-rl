import { Hono, type Context } from "hono";
import {
  bookingIdParamSchema,
  declineHostBookingSchema,
  hostBookingsQuerySchema,
  hostCancelBookingSchema,
  type BookingConfirmedEmailParams,
  type BookingDeclinedEmailParams,
  type BookingStatus,
  type CancelPenaltyType,
  type CancellationPolicy,
  type NotificationEvent,
  type NotificationService,
} from "@mini-airbnb/core";
import {
  cancelHostBooking,
  confirmHostBooking,
  declineHostBooking,
  findHostBookingDetailById,
  listHostBookings,
  type BookingGuestSummaryRecord,
  type ConfirmedDatesProvider,
  type DbInstance,
  type HostBookingDetailRecord,
} from "@mini-airbnb/db";
import { parseBody, parseOptionalBody, type ParseBodyResult } from "../lib/parse-body.js";
import { requireUser, type AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";
import { assertResourceOwner } from "../middleware/ownership-guard.js";
import {
  toBookingListingSummaryDto,
  type BookingListingSummaryDto,
  type SendBookingCancelledEmailFn,
  type SendBookingExpiredEmailFn,
} from "./bookings.js";

export type SendBookingConfirmedEmailFn = (params: BookingConfirmedEmailParams) => Promise<void>;
export type SendBookingDeclinedEmailFn = (params: BookingDeclinedEmailParams) => Promise<void>;
export type { SendBookingCancelledEmailFn, SendBookingExpiredEmailFn };

export interface BookingGuestSummaryDto {
  readonly id: string;
  readonly full_name: string;
  readonly avatar_url: string | null;
}

export interface HostBookingDetailDto {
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
  readonly guest_note: string | null;
  readonly host_decline_reason: string | null;
  readonly cancel_reason: string | null;
  readonly cancel_penalty_type: CancelPenaltyType | null;
  readonly cancel_penalty_cents: number | null;
  readonly expires_at: string;
  readonly confirmed_at: string | null;
  readonly cancelled_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly listing: BookingListingSummaryDto;
  readonly guest: BookingGuestSummaryDto;
}

export interface HostBookingsResponseDto {
  readonly bookings: HostBookingDetailDto[];
}

export interface HostBookingResponseDto {
  readonly booking: HostBookingDetailDto;
}

export interface ConfirmHostBookingResponseDto {
  readonly booking: HostBookingDetailDto;
  readonly auto_declined_count: number;
}

export interface HostBookingRouteDeps {
  readonly db: DbInstance;
  readonly notificationService: NotificationService;
  readonly confirmedDatesProvider?: ConfirmedDatesProvider;
  readonly now?: () => Date;
}

// Explicitly project only public guest profile fields so guest email and phone never leak.
function toBookingGuestSummaryDto(guest: BookingGuestSummaryRecord): BookingGuestSummaryDto {
  return {
    id: guest.id,
    full_name: guest.fullName,
    avatar_url: guest.avatarUrl,
  };
}

export function toHostBookingDetailDto(record: HostBookingDetailRecord): HostBookingDetailDto {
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
    guest_note: booking.guestNote,
    host_decline_reason: booking.hostDeclineReason,
    cancel_reason: booking.cancelReason,
    cancel_penalty_type: booking.cancelPenaltyType,
    cancel_penalty_cents: booking.cancelPenaltyCents,
    expires_at: booking.expiresAt.toISOString(),
    confirmed_at: booking.confirmedAt ? booking.confirmedAt.toISOString() : null,
    cancelled_at: booking.cancelledAt ? booking.cancelledAt.toISOString() : null,
    created_at: booking.createdAt.toISOString(),
    updated_at: booking.updatedAt.toISOString(),
    listing: toBookingListingSummaryDto(record.listing),
    guest: toBookingGuestSummaryDto(record.guest),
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

export function hostBookingRoutes(deps: HostBookingRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const getNow = deps.now ?? (() => new Date());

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

    const parsedQuery = hostBookingsQuerySchema.safeParse({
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

    const rows = await listHostBookings(deps.db, authUser.id, parsedQuery.data);

    const response: HostBookingsResponseDto = {
      bookings: rows.map(toHostBookingDetailDto),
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

    const record = await findHostBookingDetailById(deps.db, bookingId.id);
    if (!record) {
      return jsonError(c, 404, "NOT_FOUND", "Booking not found.", {});
    }

    assertResourceOwner(authUser, record.hostId);

    const response: HostBookingResponseDto = {
      booking: toHostBookingDetailDto(record),
    };
    return c.json(response, 200);
  });

  router.post("/:bookingId/confirm", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const bookingId = parseBookingIdParam(c);
    if (!bookingId.ok) {
      return bookingId.response;
    }

    const now = getNow();
    const result = await confirmHostBooking(
      deps.db,
      {
        bookingId: bookingId.id,
        hostId: authUser.id,
        now,
      },
      deps.confirmedDatesProvider,
    );

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Booking not found.", {});
      case "forbidden":
        return jsonError(c, 403, "FORBIDDEN", "You do not have permission to manage this booking.", {});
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
          "Only pending booking requests can be confirmed.",
          { status: result.status },
        );
      case "dates_unavailable":
        return jsonError(
          c,
          409,
          "BOOKING_DATES_UNAVAILABLE",
          "Selected dates are no longer available.",
          { unavailable_dates: result.unavailableDates },
        );
      case "conflict":
        return jsonError(
          c,
          409,
          "BOOKING_CONFLICT",
          "Selected dates conflict with an already confirmed booking.",
          {},
        );
      case "confirmed": {
        const confirmed = result.confirmedNotification;
        const events: NotificationEvent[] = [
          {
            type: "booking_confirmed",
            recipientUserId: confirmed.guestId,
            recipientEmail: confirmed.guestEmail,
            guestName: confirmed.guestName,
            hostName: confirmed.hostName,
            listingTitle: confirmed.listingTitle,
            bookingId: confirmed.bookingId,
            checkIn: confirmed.checkIn,
            checkOut: confirmed.checkOut,
            nights: confirmed.nights,
            guestsCount: confirmed.guestsCount,
            totalPriceCents: confirmed.totalPriceCents,
            fullAddress: confirmed.fullAddress,
            checkInInstructions: confirmed.checkInInstructions,
            createdAt: now,
          },
          ...result.autoDeclinedNotifications.map(
            (declined): NotificationEvent => ({
              type: "booking_declined",
              recipientUserId: declined.guestId,
              recipientEmail: declined.guestEmail,
              guestName: declined.guestName,
              listingTitle: declined.listingTitle,
              bookingId: declined.bookingId,
              checkIn: declined.checkIn,
              checkOut: declined.checkOut,
              nights: declined.nights,
              declineReason: declined.declineReason,
              createdAt: now,
            }),
          ),
        ];

        await deps.notificationService.dispatchBatch(events);

        const response: ConfirmHostBookingResponseDto = {
          booking: toHostBookingDetailDto(result.booking),
          auto_declined_count: result.autoDeclinedCount,
        };
        return c.json(response, 200);
      }
    }
  });

  router.post("/:bookingId/decline", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const bookingId = parseBookingIdParam(c);
    if (!bookingId.ok) {
      return bookingId.response;
    }

    const parsedBody = await parseOptionalBody(c.req.raw, declineHostBookingSchema);
    if (!parsedBody.ok) {
      return mapParseBodyError(c, parsedBody);
    }

    const now = getNow();
    const result = await declineHostBooking(deps.db, {
      bookingId: bookingId.id,
      hostId: authUser.id,
      reason: parsedBody.data.host_decline_reason ?? null,
      now,
    });

    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Booking not found.", {});
      case "forbidden":
        return jsonError(c, 403, "FORBIDDEN", "You do not have permission to manage this booking.", {});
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
          "Only pending booking requests can be declined.",
          { status: result.status },
        );
      case "declined": {
        const declined = result.declinedNotification;
        await deps.notificationService.dispatch({
          type: "booking_declined",
          recipientUserId: declined.guestId,
          recipientEmail: declined.guestEmail,
          guestName: declined.guestName,
          listingTitle: declined.listingTitle,
          bookingId: declined.bookingId,
          checkIn: declined.checkIn,
          checkOut: declined.checkOut,
          nights: declined.nights,
          declineReason: declined.declineReason,
          createdAt: now,
        });

        const response: HostBookingResponseDto = {
          booking: toHostBookingDetailDto(result.booking),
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

    const parsedBody = await parseBody(c.req.raw, hostCancelBookingSchema);
    if (!parsedBody.ok) {
      return mapParseBodyError(c, parsedBody);
    }

    const now = getNow();
    const result = await cancelHostBooking(deps.db, {
      bookingId: bookingId.id,
      hostId: authUser.id,
      reason: parsedBody.data.cancel_reason,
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
      case "invalid_state":
        return jsonError(
          c,
          409,
          "BOOKING_INVALID_STATE",
          "Only confirmed bookings can be cancelled by the host.",
          { status: result.status },
        );
      case "cancelled": {
        const notification = result.cancelledNotification;
        await deps.notificationService.dispatch({
          type: "booking_cancelled",
          recipientUserId: notification.guestId,
          recipientEmail: notification.guestEmail,
          recipientName: notification.guestName,
          actorName: notification.hostName,
          cancelledBy: "host",
          listingTitle: notification.listingTitle,
          bookingId: notification.bookingId,
          checkIn: notification.checkIn,
          checkOut: notification.checkOut,
          nights: notification.nights,
          cancelReason: notification.cancelReason,
          cancelPenaltyType: null,
          cancelPenaltyCents: null,
          createdAt: now,
        });

        const response: HostBookingResponseDto = {
          booking: toHostBookingDetailDto(result.booking),
        };
        return c.json(response, 200);
      }
    }
  });

  return router;
}
