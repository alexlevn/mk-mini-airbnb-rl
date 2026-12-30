import { Hono, type Context } from "hono";
import {
  bookingIdParamSchema,
  createBookingRequestSchema,
  type BookingRequestEmailParams,
  type BookingStatus,
  type CancelPenaltyType,
  type CancellationPolicy,
  type PropertyType,
} from "@mini-airbnb/core";
import {
  createBookingRequest,
  findGuestBookingDetailById,
  listGuestBookings,
  type BookingHostSummaryRecord,
  type BookingListingSummaryRecord,
  type ConfirmedDatesProvider,
  type DbInstance,
  type GuestBookingDetailRecord,
  type GuestBookingSummaryRecord,
} from "@mini-airbnb/db";
import { parseBody, type ParseBodyResult } from "../lib/parse-body.js";
import { requireUser, type AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";
import type { PublicListingHostDto } from "./listings.js";

export type SendBookingRequestEmailFn = (params: BookingRequestEmailParams) => Promise<void>;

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
  readonly full_address?: string;
  readonly check_in_instructions?: string | null;
}

export interface BookingRequestResponseDto {
  readonly booking: GuestBookingDetailDto;
}

export interface GuestTripsResponseDto {
  readonly trips: GuestBookingSummaryDto[];
}

export interface BookingRouteDeps {
  readonly db: DbInstance;
  readonly webBaseUrl: string;
  readonly sendBookingRequestEmail: SendBookingRequestEmailFn;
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
  };
}

export function toGuestBookingDetailDto(record: GuestBookingDetailRecord): GuestBookingDetailDto {
  const { booking } = record;
  const base: GuestBookingDetailDto = {
    ...toGuestBookingSummaryDto(record),
    guest_note: booking.guestNote,
    host_decline_reason: booking.hostDeclineReason,
    cancel_reason: booking.cancelReason,
    cancel_penalty_type: booking.cancelPenaltyType,
    cancel_penalty_cents: booking.cancelPenaltyCents,
    confirmed_at: booking.confirmedAt ? booking.confirmedAt.toISOString() : null,
    cancelled_at: booking.cancelledAt ? booking.cancelledAt.toISOString() : null,
    updated_at: booking.updatedAt.toISOString(),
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

    const result = await createBookingRequest(
      deps.db,
      {
        listingId: parsed.data.listing_id,
        guestId: authUser.id,
        checkIn: parsed.data.check_in,
        checkOut: parsed.data.check_out,
        guestsCount: parsed.data.guests_count,
        guestNote: parsed.data.guest_note ?? null,
        now: getNow(),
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
        await deps.sendBookingRequestEmail({
          to: result.hostEmail,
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
          webBaseUrl: deps.webBaseUrl,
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

    const rows = await listGuestBookings(deps.db, authUser.id);
    const response: GuestTripsResponseDto = {
      trips: rows.map(toGuestBookingSummaryDto),
    };
    return c.json(response, 200);
  });

  router.get("/:bookingId", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const parsedId = bookingIdParamSchema.safeParse(c.req.param("bookingId"));
    if (!parsedId.success) {
      return jsonError(c, 400, "VALIDATION_ERROR", "Invalid booking identifier.", {
        issues: parsedId.error.issues.map((issue) => ({
          path: "bookingId",
          message: issue.message,
        })),
      });
    }

    const record = await findGuestBookingDetailById(deps.db, parsedId.data);
    if (!record) {
      return jsonError(c, 404, "NOT_FOUND", "Booking not found.", {});
    }

    if (record.booking.guestId !== authUser.id) {
      return jsonError(c, 403, "FORBIDDEN", "You do not have permission to view this booking.", {});
    }

    const response: BookingRequestResponseDto = {
      booking: toGuestBookingDetailDto(record),
    };
    return c.json(response, 200);
  });

  return router;
}
