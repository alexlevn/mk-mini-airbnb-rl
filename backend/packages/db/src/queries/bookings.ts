import {
  AUTO_DECLINE_OVERLAP_REASON,
  PG_EXCLUSION_VIOLATION_CODE,
  calculateBookingExpiresAt,
  diffNights,
  evaluateGuestCancellation,
  formatUtcDate,
  getLastStayNight,
  getStatusesForBookingGroup,
  isBookingExpiredAt,
  isCheckInInFutureUtc,
  type BookingStatus,
  type BookingStatusGroup,
  type CancelPenaltyType,
  type CancellableGuestBookingStatus,
  type CancellationPolicy,
  type ListingStatus,
  type PropertyType,
} from "@mini-airbnb/core";
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, ne, sql } from "drizzle-orm";
import { extractPgErrorCode, type Database } from "../client.js";
import {
  blockedDates,
  bookings,
  conversations,
  listingPhotos,
  listings,
  users,
  type BookingRow,
} from "../schema.js";
import {
  defaultConfirmedDatesProvider,
  type ConfirmedDatesProvider,
} from "./calendar.js";

const UNLOCKED_BOOKING_STATUSES = ["confirmed", "completed"] as const;

function isPrivateAccessUnlocked(status: BookingStatus): boolean {
  return status === "confirmed" || status === "completed";
}

function mapNullableText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export interface BookingListingSummaryRecord {
  readonly id: string;
  readonly title: string;
  readonly propertyType: PropertyType;
  readonly city: string;
  readonly neighborhood: string;
  readonly coverPhotoUrl: string | null;
}

export interface BookingHostSummaryRecord {
  readonly id: string;
  readonly fullName: string;
  readonly avatarUrl: string | null;
}

export interface BookingGuestSummaryRecord {
  readonly id: string;
  readonly fullName: string;
  readonly avatarUrl: string | null;
}

export interface BookingPrivateAccessRecord {
  readonly fullAddress: string;
  readonly checkInInstructions: string | null;
}

export interface GuestBookingSummaryRecord {
  readonly booking: BookingRow;
  readonly listing: BookingListingSummaryRecord;
  readonly host: BookingHostSummaryRecord;
}

export interface GuestBookingDetailRecord extends GuestBookingSummaryRecord {
  readonly privateAccess: BookingPrivateAccessRecord | null;
}

export interface HostBookingDetailRecord {
  readonly booking: BookingRow;
  readonly listing: BookingListingSummaryRecord;
  readonly guest: BookingGuestSummaryRecord;
}

export interface HostBookingDetailWithOwnerRecord extends HostBookingDetailRecord {
  readonly hostId: string;
}

export interface ListBookingsFilters {
  readonly status?: BookingStatus;
  readonly group?: BookingStatusGroup;
}

export type ListHostBookingsFilters = ListBookingsFilters;

export interface BookingConfirmedNotificationRecord {
  readonly bookingId: string;
  readonly guestId: string;
  readonly guestEmail: string;
  readonly guestName: string;
  readonly hostName: string;
  readonly listingTitle: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly guestsCount: number;
  readonly totalPriceCents: number;
  readonly fullAddress: string;
  readonly checkInInstructions: string | null;
}

export interface BookingDeclinedNotificationRecord {
  readonly bookingId: string;
  readonly guestId: string;
  readonly guestEmail: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly declineReason: string | null;
}

export interface BookingExpiredNotificationRecord {
  readonly bookingId: string;
  readonly guestId: string;
  readonly guestEmail: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly expiresAt: Date;
}

export interface GuestCancelledBookingNotificationRecord {
  readonly bookingId: string;
  readonly hostId: string;
  readonly hostEmail: string;
  readonly hostName: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly cancelReason: string | null;
  readonly cancelPenaltyType: CancelPenaltyType;
  readonly cancelPenaltyCents: number;
}

export interface HostCancelledBookingNotificationRecord {
  readonly bookingId: string;
  readonly guestId: string;
  readonly guestEmail: string;
  readonly guestName: string;
  readonly hostName: string;
  readonly listingTitle: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
  readonly cancelReason: string;
}

export interface BookingCompletedNotificationRecord {
  readonly bookingId: string;
  readonly guestId: string;
  readonly guestEmail: string;
  readonly guestName: string;
  readonly listingTitle: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
}

export interface CreateBookingRequestDbInput {
  readonly listingId: string;
  readonly guestId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guestsCount: number;
  readonly guestNote: string | null;
  readonly now?: Date;
}

export type CreateBookingRequestResult =
  | {
      readonly kind: "created";
      readonly booking: GuestBookingDetailRecord;
      readonly hostEmail: string;
      readonly guestName: string;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "self_booking" }
  | { readonly kind: "not_bookable"; readonly status: ListingStatus }
  | { readonly kind: "check_in_in_past" }
  | {
      readonly kind: "below_min_nights";
      readonly minNights: number;
      readonly nights: number;
    }
  | {
      readonly kind: "exceeds_max_guests";
      readonly maxGuests: number;
      readonly guestsCount: number;
    }
  | {
      readonly kind: "dates_unavailable";
      readonly unavailableDates: string[];
    };

export interface ConfirmHostBookingDbInput {
  readonly bookingId: string;
  readonly hostId: string;
  readonly now?: Date;
}

export type ConfirmHostBookingResult =
  | {
      readonly kind: "confirmed";
      readonly booking: HostBookingDetailRecord;
      readonly autoDeclinedCount: number;
      readonly confirmedNotification: BookingConfirmedNotificationRecord;
      readonly autoDeclinedNotifications: BookingDeclinedNotificationRecord[];
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | {
      readonly kind: "expired";
      readonly expiredNotification: BookingExpiredNotificationRecord | null;
    }
  | { readonly kind: "conflict" }
  | {
      readonly kind: "dates_unavailable";
      readonly unavailableDates: string[];
    }
  | { readonly kind: "invalid_state"; readonly status: BookingStatus };

export interface DeclineHostBookingDbInput {
  readonly bookingId: string;
  readonly hostId: string;
  readonly reason: string | null;
  readonly now?: Date;
}

export type DeclineHostBookingResult =
  | {
      readonly kind: "declined";
      readonly booking: HostBookingDetailRecord;
      readonly declinedNotification: BookingDeclinedNotificationRecord;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | {
      readonly kind: "expired";
      readonly expiredNotification: BookingExpiredNotificationRecord | null;
    }
  | { readonly kind: "invalid_state"; readonly status: BookingStatus };

export interface ExpireOverduePendingBookingsResult {
  readonly expiredCount: number;
  readonly notifications: BookingExpiredNotificationRecord[];
}

export interface MaintenanceSweepOptions {
  readonly listingId?: string;
}

export interface CompletePastConfirmedBookingsResult {
  readonly completedCount: number;
  readonly notifications: BookingCompletedNotificationRecord[];
}

export interface GetGuestBookingCancelPreviewDbInput {
  readonly bookingId: string;
  readonly guestId: string;
  readonly now?: Date;
}

export interface GuestBookingCancelPreviewRecord {
  readonly bookingId: string;
  readonly status: CancellableGuestBookingStatus;
  readonly cancellationPolicy: CancellationPolicy;
  readonly cancelPenaltyType: CancelPenaltyType;
  readonly cancelPenaltyCents: number;
  readonly totalPriceCents: number;
  readonly nightlyPriceSnapshotCents: number;
  readonly freeCancelDeadline: Date | null;
  readonly evaluatedAt: Date;
}

export type GetGuestBookingCancelPreviewResult =
  | {
      readonly kind: "preview";
      readonly preview: GuestBookingCancelPreviewRecord;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "expired" }
  | { readonly kind: "invalid_state"; readonly status: BookingStatus };

export interface CancelGuestBookingDbInput {
  readonly bookingId: string;
  readonly guestId: string;
  readonly reason: string | null;
  readonly now?: Date;
}

export type CancelGuestBookingResult =
  | {
      readonly kind: "cancelled";
      readonly booking: GuestBookingDetailRecord;
      readonly cancelledNotification: GuestCancelledBookingNotificationRecord;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | {
      readonly kind: "expired";
      readonly expiredNotification: BookingExpiredNotificationRecord | null;
    }
  | { readonly kind: "invalid_state"; readonly status: BookingStatus };

export interface CancelHostBookingDbInput {
  readonly bookingId: string;
  readonly hostId: string;
  readonly reason: string;
  readonly now?: Date;
}

export type CancelHostBookingResult =
  | {
      readonly kind: "cancelled";
      readonly booking: HostBookingDetailRecord;
      readonly cancelledNotification: HostCancelledBookingNotificationRecord;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "invalid_state"; readonly status: BookingStatus };

async function fetchCoverPhotoUrl(
  db: Database,
  listingId: string,
): Promise<string | null> {
  const [photo] = await db
    .select({ url: listingPhotos.url })
    .from(listingPhotos)
    .where(eq(listingPhotos.listingId, listingId))
    .orderBy(
      asc(listingPhotos.sortOrder),
      asc(listingPhotos.createdAt),
      asc(listingPhotos.id),
    )
    .limit(1);

  return photo?.url ?? null;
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

async function buildExpiredNotification(
  db: Database,
  booking: BookingRow,
  listingTitle: string,
): Promise<BookingExpiredNotificationRecord> {
  const [guest] = await db
    .select({
      fullName: users.fullName,
      email: users.email,
    })
    .from(users)
    .where(eq(users.id, booking.guestId))
    .limit(1);

  if (!guest) {
    throw new Error("Booking guest user record not found.");
  }

  return {
    bookingId: booking.id,
    guestId: booking.guestId,
    guestEmail: guest.email,
    guestName: guest.fullName,
    listingTitle,
    checkIn: booking.checkIn,
    checkOut: booking.checkOut,
    nights: booking.nights,
    expiresAt: booking.expiresAt,
  };
}

export async function createBookingRequest(
  db: Database,
  input: CreateBookingRequestDbInput,
  confirmedDatesProvider: ConfirmedDatesProvider = defaultConfirmedDatesProvider,
): Promise<CreateBookingRequestResult> {
  const now = input.now ?? new Date();
  const nights = diffNights(input.checkIn, input.checkOut);
  const lastNight = getLastStayNight(input.checkIn, input.checkOut);

  return db.transaction(async (tx) => {
    // Lock the listing row so price/policy snapshots and availability checks serialize with calendar and listing edits.
    // Project only public/booking-validation columns so private street address and check-in instructions stay inside PostgreSQL.
    const [listing] = await tx
      .select({
        id: listings.id,
        hostId: listings.hostId,
        title: listings.title,
        propertyType: listings.propertyType,
        city: listings.city,
        neighborhood: listings.neighborhood,
        maxGuests: listings.maxGuests,
        nightlyPriceCents: listings.nightlyPriceCents,
        cleaningFeeCents: listings.cleaningFeeCents,
        minNights: listings.minNights,
        cancellationPolicy: listings.cancellationPolicy,
        status: listings.status,
      })
      .from(listings)
      .where(eq(listings.id, input.listingId))
      .for("update");

    if (!listing) {
      return { kind: "not_found" };
    }

    if (listing.hostId === input.guestId) {
      return { kind: "self_booking" };
    }

    if (listing.status !== "published") {
      return { kind: "not_bookable", status: listing.status };
    }

    if (!isCheckInInFutureUtc(now, input.checkIn)) {
      return { kind: "check_in_in_past" };
    }

    if (nights < listing.minNights) {
      return {
        kind: "below_min_nights",
        minNights: listing.minNights,
        nights,
      };
    }

    if (input.guestsCount > listing.maxGuests) {
      return {
        kind: "exceeds_max_guests",
        maxGuests: listing.maxGuests,
        guestsCount: input.guestsCount,
      };
    }

    const blockedRows = await tx
      .select({ blockedDate: blockedDates.blockedDate })
      .from(blockedDates)
      .where(
        and(
          eq(blockedDates.listingId, listing.id),
          gte(blockedDates.blockedDate, input.checkIn),
          lte(blockedDates.blockedDate, lastNight),
        ),
      )
      .orderBy(asc(blockedDates.blockedDate));

    const confirmedDates = await confirmedDatesProvider(tx, {
      listingId: listing.id,
      startDate: input.checkIn,
      endDate: lastNight,
    });

    const unavailableSet = new Set<string>();
    for (const row of blockedRows) {
      unavailableSet.add(row.blockedDate);
    }
    for (const date of confirmedDates) {
      if (date >= input.checkIn && date <= lastNight) {
        unavailableSet.add(date);
      }
    }

    if (unavailableSet.size > 0) {
      const unavailableDates = Array.from(unavailableSet).sort((a, b) =>
        a < b ? -1 : a > b ? 1 : 0,
      );
      return {
        kind: "dates_unavailable",
        unavailableDates,
      };
    }

    const nightlyPriceSnapshotCents = listing.nightlyPriceCents;
    const cleaningFeeSnapshotCents = listing.cleaningFeeCents;
    const totalPriceCents =
      nights * nightlyPriceSnapshotCents + cleaningFeeSnapshotCents;

    if (!Number.isSafeInteger(totalPriceCents) || totalPriceCents <= 0) {
      throw new RangeError("Calculated booking total exceeds safe integer range.");
    }

    const expiresAt = calculateBookingExpiresAt(now, input.checkIn);

    // Load host (with email strictly for outbound Mailpit dispatch) and guest display name in one query.
    const participantRows = await tx
      .select({
        id: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
        email: users.email,
      })
      .from(users)
      .where(inArray(users.id, [listing.hostId, input.guestId]));

    const hostRow = participantRows.find((row) => row.id === listing.hostId);
    const guestRow = participantRows.find((row) => row.id === input.guestId);
    if (!hostRow || !guestRow) {
      throw new Error("Booking participant user record not found.");
    }

    const [created] = await tx
      .insert(bookings)
      .values({
        listingId: listing.id,
        guestId: input.guestId,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        nights,
        guestsCount: input.guestsCount,
        nightlyPriceSnapshotCents,
        cleaningFeeSnapshotCents,
        totalPriceCents,
        cancellationPolicySnapshot: listing.cancellationPolicy,
        status: "pending",
        guestNote: input.guestNote,
        expiresAt,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!created) {
      throw new Error("Failed to insert booking row.");
    }

    // Sync any existing conversation for this (listing, guest) pair to link the latest booking.
    await tx
      .update(conversations)
      .set({ bookingId: created.id })
      .where(
        and(
          eq(conversations.listingId, listing.id),
          eq(conversations.guestId, input.guestId),
        ),
      );

    const coverPhotoUrl = await fetchCoverPhotoUrl(tx, listing.id);

    return {
      kind: "created",
      booking: {
        booking: created,
        listing: {
          id: listing.id,
          title: listing.title,
          propertyType: listing.propertyType,
          city: listing.city,
          neighborhood: listing.neighborhood,
          coverPhotoUrl,
        },
        host: {
          id: hostRow.id,
          fullName: hostRow.fullName,
          avatarUrl: hostRow.avatarUrl,
        },
        // Newly created requests are always pending, so private address/instructions remain locked.
        privateAccess: null,
      },
      hostEmail: hostRow.email,
      guestName: guestRow.fullName,
    };
  });
}

function buildStatusFilterCondition(filters?: ListBookingsFilters) {
  if (filters?.status !== undefined && filters?.group !== undefined) {
    throw new RangeError("Cannot combine status and group booking filters.");
  }
  if (filters?.status !== undefined) {
    return eq(bookings.status, filters.status);
  }
  if (filters?.group !== undefined) {
    return inArray(bookings.status, [...getStatusesForBookingGroup(filters.group)]);
  }
  return undefined;
}

export async function listGuestBookings(
  db: Database,
  guestId: string,
  filters?: ListBookingsFilters,
): Promise<GuestBookingSummaryRecord[]> {
  const conditions = [eq(bookings.guestId, guestId)];
  const statusCondition = buildStatusFilterCondition(filters);
  if (statusCondition !== undefined) {
    conditions.push(statusCondition);
  }

  // Project only public listing and host columns so private address, instructions, email, and phone never leave PostgreSQL.
  const rows = await db
    .select({
      booking: bookings,
      listing: {
        id: listings.id,
        title: listings.title,
        propertyType: listings.propertyType,
        city: listings.city,
        neighborhood: listings.neighborhood,
      },
      host: {
        id: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
      },
    })
    .from(bookings)
    .innerJoin(listings, eq(bookings.listingId, listings.id))
    .innerJoin(users, eq(listings.hostId, users.id))
    .where(and(...conditions))
    .orderBy(desc(bookings.createdAt), desc(bookings.id));

  if (rows.length === 0) {
    return [];
  }

  const coverByListingId = await fetchCoverPhotoUrlsByListingIds(
    db,
    rows.map((row) => row.listing.id),
  );

  return rows.map((row) => ({
    booking: row.booking,
    listing: {
      ...row.listing,
      coverPhotoUrl: coverByListingId.get(row.listing.id) ?? null,
    },
    host: row.host,
  }));
}

export async function findGuestBookingDetailById(
  db: Database,
  bookingId: string,
): Promise<GuestBookingDetailRecord | null> {
  // Only project private street address and check-in instructions when status is confirmed/completed.
  const [row] = await db
    .select({
      booking: bookings,
      listing: {
        id: listings.id,
        title: listings.title,
        propertyType: listings.propertyType,
        city: listings.city,
        neighborhood: listings.neighborhood,
      },
      host: {
        id: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
      },
      unlockedFullAddress: sql<
        string | null
      >`CASE WHEN ${bookings.status} IN ('confirmed', 'completed') THEN ${listings.fullAddress} ELSE NULL END`.mapWith(
        mapNullableText,
      ),
      unlockedCheckInInstructions: sql<
        string | null
      >`CASE WHEN ${bookings.status} IN ('confirmed', 'completed') THEN ${listings.checkInInstructions} ELSE NULL END`.mapWith(
        mapNullableText,
      ),
    })
    .from(bookings)
    .innerJoin(listings, eq(bookings.listingId, listings.id))
    .innerJoin(users, eq(listings.hostId, users.id))
    .where(eq(bookings.id, bookingId))
    .limit(1);

  if (!row) {
    return null;
  }

  const coverPhotoUrl = await fetchCoverPhotoUrl(db, row.listing.id);
  const privateAccess: BookingPrivateAccessRecord | null =
    isPrivateAccessUnlocked(row.booking.status) && row.unlockedFullAddress !== null
      ? {
          fullAddress: row.unlockedFullAddress,
          checkInInstructions: row.unlockedCheckInInstructions,
        }
      : null;

  return {
    booking: row.booking,
    listing: {
      ...row.listing,
      coverPhotoUrl,
    },
    host: row.host,
    privateAccess,
  };
}

export async function hasConfirmedOrCompletedBookingForListing(
  db: Database,
  listingId: string,
  guestId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        eq(bookings.listingId, listingId),
        eq(bookings.guestId, guestId),
        inArray(bookings.status, [...UNLOCKED_BOOKING_STATUSES]),
      ),
    )
    .limit(1);

  return row !== undefined;
}

export async function listHostBookings(
  db: Database,
  hostId: string,
  filters?: ListBookingsFilters,
): Promise<HostBookingDetailRecord[]> {
  const conditions = [eq(listings.hostId, hostId)];
  const statusCondition = buildStatusFilterCondition(filters);
  if (statusCondition !== undefined) {
    conditions.push(statusCondition);
  }

  // Project only public guest fields (id, fullName, avatarUrl) — never expose guest email or phone.
  const rows = await db
    .select({
      booking: bookings,
      listing: {
        id: listings.id,
        title: listings.title,
        propertyType: listings.propertyType,
        city: listings.city,
        neighborhood: listings.neighborhood,
      },
      guest: {
        id: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
      },
    })
    .from(bookings)
    .innerJoin(listings, eq(bookings.listingId, listings.id))
    .innerJoin(users, eq(bookings.guestId, users.id))
    .where(and(...conditions))
    .orderBy(desc(bookings.createdAt), desc(bookings.id));

  if (rows.length === 0) {
    return [];
  }

  const coverByListingId = await fetchCoverPhotoUrlsByListingIds(
    db,
    rows.map((row) => row.listing.id),
  );

  return rows.map((row) => ({
    booking: row.booking,
    listing: {
      ...row.listing,
      coverPhotoUrl: coverByListingId.get(row.listing.id) ?? null,
    },
    guest: row.guest,
  }));
}

export async function findHostBookingDetailById(
  db: Database,
  bookingId: string,
): Promise<HostBookingDetailWithOwnerRecord | null> {
  const [row] = await db
    .select({
      hostId: listings.hostId,
      booking: bookings,
      listing: {
        id: listings.id,
        title: listings.title,
        propertyType: listings.propertyType,
        city: listings.city,
        neighborhood: listings.neighborhood,
      },
      guest: {
        id: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
      },
    })
    .from(bookings)
    .innerJoin(listings, eq(bookings.listingId, listings.id))
    .innerJoin(users, eq(bookings.guestId, users.id))
    .where(eq(bookings.id, bookingId))
    .limit(1);

  if (!row) {
    return null;
  }

  const coverPhotoUrl = await fetchCoverPhotoUrl(db, row.listing.id);

  return {
    hostId: row.hostId,
    booking: row.booking,
    listing: {
      ...row.listing,
      coverPhotoUrl,
    },
    guest: row.guest,
  };
}

function assertValidDate(value: Date, label: string): void {
  if (!Number.isFinite(value.getTime())) {
    throw new RangeError(`${label} must be a valid Date.`);
  }
}

export async function confirmHostBooking(
  db: Database,
  input: ConfirmHostBookingDbInput,
  confirmedDatesProvider: ConfirmedDatesProvider = defaultConfirmedDatesProvider,
): Promise<ConfirmHostBookingResult> {
  const now = input.now ?? new Date();
  assertValidDate(now, "Confirmation timestamp");

  try {
    return await db.transaction(async (tx) => {
      const [initial] = await tx
        .select({
          bookingId: bookings.id,
          listingId: bookings.listingId,
          hostId: listings.hostId,
        })
        .from(bookings)
        .innerJoin(listings, eq(bookings.listingId, listings.id))
        .where(eq(bookings.id, input.bookingId))
        .limit(1);

      if (!initial) {
        return { kind: "not_found" };
      }

      if (initial.hostId !== input.hostId) {
        return { kind: "forbidden" };
      }

      // Lock the parent listing row first so concurrent approvals, declines, booking requests,
      // and calendar blocks serialize cleanly without PostgreSQL deadlocks (40P01).
      const [listing] = await tx
        .select({
          id: listings.id,
          hostId: listings.hostId,
          title: listings.title,
          propertyType: listings.propertyType,
          city: listings.city,
          neighborhood: listings.neighborhood,
          fullAddress: listings.fullAddress,
          checkInInstructions: listings.checkInInstructions,
        })
        .from(listings)
        .where(eq(listings.id, initial.listingId))
        .for("update");

      if (!listing) {
        return { kind: "not_found" };
      }

      if (listing.hostId !== input.hostId) {
        return { kind: "forbidden" };
      }

      // Re-read the booking after acquiring the listing lock to observe any freshly committed state.
      const [current] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, input.bookingId))
        .limit(1);

      if (!current) {
        return { kind: "not_found" };
      }

      if (current.status === "pending" && isBookingExpiredAt(current.expiresAt, now)) {
        const [expiredRow] = await tx
          .update(bookings)
          .set({
            status: "expired",
            updatedAt: now,
          })
          .where(and(eq(bookings.id, current.id), eq(bookings.status, "pending")))
          .returning();

        const expiredNotification = expiredRow
          ? await buildExpiredNotification(tx, expiredRow, listing.title)
          : null;

        return {
          kind: "expired",
          expiredNotification,
        };
      }

      if (current.status !== "pending") {
        // A concurrent confirmation may have just won and auto-declined this request; surface BOOKING_CONFLICT.
        const [overlappingConfirmed] = await tx
          .select({ id: bookings.id })
          .from(bookings)
          .where(
            and(
              eq(bookings.listingId, listing.id),
              ne(bookings.id, current.id),
              eq(bookings.status, "confirmed"),
              lt(bookings.checkIn, current.checkOut),
              gt(bookings.checkOut, current.checkIn),
            ),
          )
          .limit(1);

        if (overlappingConfirmed) {
          return { kind: "conflict" };
        }

        if (current.status === "expired") {
          return { kind: "expired", expiredNotification: null };
        }

        return { kind: "invalid_state", status: current.status };
      }

      const lastNight = getLastStayNight(current.checkIn, current.checkOut);
      const blockedRows = await tx
        .select({ blockedDate: blockedDates.blockedDate })
        .from(blockedDates)
        .where(
          and(
            eq(blockedDates.listingId, listing.id),
            gte(blockedDates.blockedDate, current.checkIn),
            lte(blockedDates.blockedDate, lastNight),
          ),
        )
        .orderBy(asc(blockedDates.blockedDate));

      if (blockedRows.length > 0) {
        return {
          kind: "dates_unavailable",
          unavailableDates: blockedRows.map((row) => row.blockedDate),
        };
      }

      const confirmedDates = await confirmedDatesProvider(tx, {
        listingId: listing.id,
        startDate: current.checkIn,
        endDate: lastNight,
      });
      for (const date of confirmedDates) {
        if (date >= current.checkIn && date <= lastNight) {
          return { kind: "conflict" };
        }
      }

      const [confirmedRow] = await tx
        .update(bookings)
        .set({
          status: "confirmed",
          confirmedAt: now,
          updatedAt: now,
        })
        .where(and(eq(bookings.id, current.id), eq(bookings.status, "pending")))
        .returning();

      if (!confirmedRow) {
        // Background expiration may have flipped this pending row right before the conditional update.
        const [reloaded] = await tx
          .select({ status: bookings.status })
          .from(bookings)
          .where(eq(bookings.id, current.id))
          .limit(1);

        if (reloaded?.status === "expired") {
          return { kind: "expired", expiredNotification: null };
        }

        return {
          kind: "invalid_state",
          status: reloaded?.status ?? current.status,
        };
      }

      // Auto-decline every other pending request overlapping [check_in, check_out) on the same listing.
      const autoDeclinedRows = await tx
        .update(bookings)
        .set({
          status: "declined",
          hostDeclineReason: AUTO_DECLINE_OVERLAP_REASON,
          updatedAt: now,
        })
        .where(
          and(
            eq(bookings.listingId, listing.id),
            ne(bookings.id, confirmedRow.id),
            eq(bookings.status, "pending"),
            lt(bookings.checkIn, confirmedRow.checkOut),
            gt(bookings.checkOut, confirmedRow.checkIn),
          ),
        )
        .returning();

      const participantIds = Array.from(
        new Set([
          listing.hostId,
          confirmedRow.guestId,
          ...autoDeclinedRows.map((row) => row.guestId),
        ]),
      );

      const participantRows = await tx
        .select({
          id: users.id,
          fullName: users.fullName,
          avatarUrl: users.avatarUrl,
          email: users.email,
        })
        .from(users)
        .where(inArray(users.id, participantIds));

      const usersById = new Map(participantRows.map((row) => [row.id, row]));
      const hostUser = usersById.get(listing.hostId);
      const winningGuest = usersById.get(confirmedRow.guestId);
      if (!hostUser || !winningGuest) {
        throw new Error("Booking participant user record not found.");
      }

      const coverPhotoUrl = await fetchCoverPhotoUrl(tx, listing.id);

      const confirmedNotification: BookingConfirmedNotificationRecord = {
        bookingId: confirmedRow.id,
        guestId: confirmedRow.guestId,
        guestEmail: winningGuest.email,
        guestName: winningGuest.fullName,
        hostName: hostUser.fullName,
        listingTitle: listing.title,
        checkIn: confirmedRow.checkIn,
        checkOut: confirmedRow.checkOut,
        nights: confirmedRow.nights,
        guestsCount: confirmedRow.guestsCount,
        totalPriceCents: confirmedRow.totalPriceCents,
        fullAddress: listing.fullAddress,
        checkInInstructions: listing.checkInInstructions,
      };

      const autoDeclinedNotifications: BookingDeclinedNotificationRecord[] =
        autoDeclinedRows.map((declinedRow) => {
          const declinedGuest = usersById.get(declinedRow.guestId);
          if (!declinedGuest) {
            throw new Error("Auto-declined booking guest user record not found.");
          }
          return {
            bookingId: declinedRow.id,
            guestId: declinedRow.guestId,
            guestEmail: declinedGuest.email,
            guestName: declinedGuest.fullName,
            listingTitle: listing.title,
            checkIn: declinedRow.checkIn,
            checkOut: declinedRow.checkOut,
            nights: declinedRow.nights,
            declineReason: declinedRow.hostDeclineReason,
          };
        });

      return {
        kind: "confirmed",
        booking: {
          booking: confirmedRow,
          listing: {
            id: listing.id,
            title: listing.title,
            propertyType: listing.propertyType,
            city: listing.city,
            neighborhood: listing.neighborhood,
            coverPhotoUrl,
          },
          guest: {
            id: winningGuest.id,
            fullName: winningGuest.fullName,
            avatarUrl: winningGuest.avatarUrl,
          },
        },
        autoDeclinedCount: autoDeclinedRows.length,
        confirmedNotification,
        autoDeclinedNotifications,
      };
    });
  } catch (err) {
    // Catch GiST exclusion violation outside the transaction so Drizzle cleanly rolls back aborted SQL state.
    if (extractPgErrorCode(err) === PG_EXCLUSION_VIOLATION_CODE) {
      return { kind: "conflict" };
    }
    throw err;
  }
}

export async function declineHostBooking(
  db: Database,
  input: DeclineHostBookingDbInput,
): Promise<DeclineHostBookingResult> {
  const now = input.now ?? new Date();
  assertValidDate(now, "Decline timestamp");

  return db.transaction(async (tx) => {
    const [initial] = await tx
      .select({
        bookingId: bookings.id,
        listingId: bookings.listingId,
        hostId: listings.hostId,
      })
      .from(bookings)
      .innerJoin(listings, eq(bookings.listingId, listings.id))
      .where(eq(bookings.id, input.bookingId))
      .limit(1);

    if (!initial) {
      return { kind: "not_found" };
    }

    if (initial.hostId !== input.hostId) {
      return { kind: "forbidden" };
    }

    // Lock the parent listing row so declines serialize with concurrent confirmations on the same stay.
    const [listing] = await tx
      .select({
        id: listings.id,
        hostId: listings.hostId,
        title: listings.title,
        propertyType: listings.propertyType,
        city: listings.city,
        neighborhood: listings.neighborhood,
      })
      .from(listings)
      .where(eq(listings.id, initial.listingId))
      .for("update");

    if (!listing) {
      return { kind: "not_found" };
    }

    if (listing.hostId !== input.hostId) {
      return { kind: "forbidden" };
    }

    const [current] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, input.bookingId))
      .limit(1);

    if (!current) {
      return { kind: "not_found" };
    }

    if (current.status === "pending" && isBookingExpiredAt(current.expiresAt, now)) {
      const [expiredRow] = await tx
        .update(bookings)
        .set({
          status: "expired",
          updatedAt: now,
        })
        .where(and(eq(bookings.id, current.id), eq(bookings.status, "pending")))
        .returning();

      const expiredNotification = expiredRow
        ? await buildExpiredNotification(tx, expiredRow, listing.title)
        : null;

      return {
        kind: "expired",
        expiredNotification,
      };
    }

    if (current.status === "expired") {
      return { kind: "expired", expiredNotification: null };
    }

    if (current.status !== "pending") {
      return { kind: "invalid_state", status: current.status };
    }

    const [declinedRow] = await tx
      .update(bookings)
      .set({
        status: "declined",
        hostDeclineReason: input.reason,
        updatedAt: now,
      })
      .where(and(eq(bookings.id, current.id), eq(bookings.status, "pending")))
      .returning();

    if (!declinedRow) {
      const [reloaded] = await tx
        .select({ status: bookings.status })
        .from(bookings)
        .where(eq(bookings.id, current.id))
        .limit(1);

      if (reloaded?.status === "expired") {
        return { kind: "expired", expiredNotification: null };
      }

      return {
        kind: "invalid_state",
        status: reloaded?.status ?? current.status,
      };
    }

    const [guest] = await tx
      .select({
        id: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
        email: users.email,
      })
      .from(users)
      .where(eq(users.id, declinedRow.guestId))
      .limit(1);

    if (!guest) {
      throw new Error("Booking guest user record not found.");
    }

    const coverPhotoUrl = await fetchCoverPhotoUrl(tx, listing.id);

    return {
      kind: "declined",
      booking: {
        booking: declinedRow,
        listing: {
          id: listing.id,
          title: listing.title,
          propertyType: listing.propertyType,
          city: listing.city,
          neighborhood: listing.neighborhood,
          coverPhotoUrl,
        },
        guest: {
          id: guest.id,
          fullName: guest.fullName,
          avatarUrl: guest.avatarUrl,
        },
      },
      declinedNotification: {
        bookingId: declinedRow.id,
        guestId: declinedRow.guestId,
        guestEmail: guest.email,
        guestName: guest.fullName,
        listingTitle: listing.title,
        checkIn: declinedRow.checkIn,
        checkOut: declinedRow.checkOut,
        nights: declinedRow.nights,
        declineReason: declinedRow.hostDeclineReason,
      },
    };
  });
}

export async function getGuestBookingCancelPreview(
  db: Database,
  input: GetGuestBookingCancelPreviewDbInput,
): Promise<GetGuestBookingCancelPreviewResult> {
  const now = input.now ?? new Date();
  assertValidDate(now, "Cancellation preview timestamp");

  const [row] = await db
    .select({
      id: bookings.id,
      guestId: bookings.guestId,
      status: bookings.status,
      cancellationPolicySnapshot: bookings.cancellationPolicySnapshot,
      checkIn: bookings.checkIn,
      createdAt: bookings.createdAt,
      expiresAt: bookings.expiresAt,
      nightlyPriceSnapshotCents: bookings.nightlyPriceSnapshotCents,
      totalPriceCents: bookings.totalPriceCents,
    })
    .from(bookings)
    .where(eq(bookings.id, input.bookingId))
    .limit(1);

  if (!row) {
    return { kind: "not_found" };
  }

  if (row.guestId !== input.guestId) {
    return { kind: "forbidden" };
  }

  // Preview is strictly read-only: overdue pending bookings surface BOOKING_EXPIRED without mutating DB.
  if (row.status === "pending" && isBookingExpiredAt(row.expiresAt, now)) {
    return { kind: "expired" };
  }

  if (row.status !== "pending" && row.status !== "confirmed") {
    return { kind: "invalid_state", status: row.status };
  }

  const evaluation = evaluateGuestCancellation({
    status: row.status,
    cancellationPolicy: row.cancellationPolicySnapshot,
    checkIn: row.checkIn,
    createdAt: row.createdAt,
    now,
    nightlyPriceSnapshotCents: row.nightlyPriceSnapshotCents,
    totalPriceCents: row.totalPriceCents,
  });

  return {
    kind: "preview",
    preview: {
      bookingId: row.id,
      status: row.status,
      cancellationPolicy: row.cancellationPolicySnapshot,
      cancelPenaltyType: evaluation.cancelPenaltyType,
      cancelPenaltyCents: evaluation.cancelPenaltyCents,
      totalPriceCents: row.totalPriceCents,
      nightlyPriceSnapshotCents: row.nightlyPriceSnapshotCents,
      freeCancelDeadline: evaluation.freeCancelDeadline,
      evaluatedAt: evaluation.evaluatedAt,
    },
  };
}

export async function cancelGuestBooking(
  db: Database,
  input: CancelGuestBookingDbInput,
): Promise<CancelGuestBookingResult> {
  const now = input.now ?? new Date();
  assertValidDate(now, "Cancellation timestamp");

  return db.transaction(async (tx) => {
    const [initial] = await tx
      .select({
        bookingId: bookings.id,
        listingId: bookings.listingId,
        guestId: bookings.guestId,
      })
      .from(bookings)
      .where(eq(bookings.id, input.bookingId))
      .limit(1);

    if (!initial) {
      return { kind: "not_found" };
    }

    if (initial.guestId !== input.guestId) {
      return { kind: "forbidden" };
    }

    // Lock the parent listing row first so cancellations serialize with concurrent approvals,
    // declines, and calendar edits without PostgreSQL deadlocks (40P01).
    const [listing] = await tx
      .select({
        id: listings.id,
        hostId: listings.hostId,
        title: listings.title,
        propertyType: listings.propertyType,
        city: listings.city,
        neighborhood: listings.neighborhood,
      })
      .from(listings)
      .where(eq(listings.id, initial.listingId))
      .for("update");

    if (!listing) {
      return { kind: "not_found" };
    }

    const [current] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, input.bookingId))
      .limit(1);

    if (!current) {
      return { kind: "not_found" };
    }

    if (current.guestId !== input.guestId) {
      return { kind: "forbidden" };
    }

    if (current.status === "pending" && isBookingExpiredAt(current.expiresAt, now)) {
      const [expiredRow] = await tx
        .update(bookings)
        .set({
          status: "expired",
          updatedAt: now,
        })
        .where(and(eq(bookings.id, current.id), eq(bookings.status, "pending")))
        .returning();

      const expiredNotification = expiredRow
        ? await buildExpiredNotification(tx, expiredRow, listing.title)
        : null;

      return {
        kind: "expired",
        expiredNotification,
      };
    }

    if (current.status !== "pending" && current.status !== "confirmed") {
      return { kind: "invalid_state", status: current.status };
    }

    const evaluation = evaluateGuestCancellation({
      status: current.status,
      cancellationPolicy: current.cancellationPolicySnapshot,
      checkIn: current.checkIn,
      createdAt: current.createdAt,
      now,
      nightlyPriceSnapshotCents: current.nightlyPriceSnapshotCents,
      totalPriceCents: current.totalPriceCents,
    });

    const [cancelledRow] = await tx
      .update(bookings)
      .set({
        status: "cancelled_by_guest",
        cancelReason: input.reason,
        cancelPenaltyType: evaluation.cancelPenaltyType,
        cancelPenaltyCents: evaluation.cancelPenaltyCents,
        cancelledAt: now,
        updatedAt: now,
      })
      .where(and(eq(bookings.id, current.id), eq(bookings.status, current.status)))
      .returning();

    if (!cancelledRow) {
      const [reloaded] = await tx
        .select({ status: bookings.status })
        .from(bookings)
        .where(eq(bookings.id, current.id))
        .limit(1);

      if (current.status === "pending" && reloaded?.status === "expired") {
        return { kind: "expired", expiredNotification: null };
      }

      return {
        kind: "invalid_state",
        status: reloaded?.status ?? current.status,
      };
    }

    const participantRows = await tx
      .select({
        id: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
        email: users.email,
      })
      .from(users)
      .where(inArray(users.id, [listing.hostId, cancelledRow.guestId]));

    const hostUser = participantRows.find((row) => row.id === listing.hostId);
    const guestUser = participantRows.find((row) => row.id === cancelledRow.guestId);
    if (!hostUser || !guestUser) {
      throw new Error("Booking participant user record not found.");
    }

    const coverPhotoUrl = await fetchCoverPhotoUrl(tx, listing.id);

    return {
      kind: "cancelled",
      booking: {
        booking: cancelledRow,
        listing: {
          id: listing.id,
          title: listing.title,
          propertyType: listing.propertyType,
          city: listing.city,
          neighborhood: listing.neighborhood,
          coverPhotoUrl,
        },
        host: {
          id: hostUser.id,
          fullName: hostUser.fullName,
          avatarUrl: hostUser.avatarUrl,
        },
        // Cancelled bookings immediately revoke private street address and check-in instructions.
        privateAccess: null,
      },
      cancelledNotification: {
        bookingId: cancelledRow.id,
        hostId: hostUser.id,
        hostEmail: hostUser.email,
        hostName: hostUser.fullName,
        guestName: guestUser.fullName,
        listingTitle: listing.title,
        checkIn: cancelledRow.checkIn,
        checkOut: cancelledRow.checkOut,
        nights: cancelledRow.nights,
        cancelReason: cancelledRow.cancelReason,
        cancelPenaltyType: evaluation.cancelPenaltyType,
        cancelPenaltyCents: evaluation.cancelPenaltyCents,
      },
    };
  });
}

export async function cancelHostBooking(
  db: Database,
  input: CancelHostBookingDbInput,
): Promise<CancelHostBookingResult> {
  const now = input.now ?? new Date();
  assertValidDate(now, "Cancellation timestamp");

  // Enforce non-blank host cancellation reason even if called directly without HTTP Zod validation.
  const trimmedReason = input.reason.trim();
  if (trimmedReason.length === 0) {
    throw new RangeError("Host cancellation reason must be non-empty.");
  }

  return db.transaction(async (tx) => {
    const [initial] = await tx
      .select({
        bookingId: bookings.id,
        listingId: bookings.listingId,
        hostId: listings.hostId,
      })
      .from(bookings)
      .innerJoin(listings, eq(bookings.listingId, listings.id))
      .where(eq(bookings.id, input.bookingId))
      .limit(1);

    if (!initial) {
      return { kind: "not_found" };
    }

    if (initial.hostId !== input.hostId) {
      return { kind: "forbidden" };
    }

    // Lock the parent listing row first so host cancellations serialize with guest cancellations
    // and calendar mutations without PostgreSQL deadlocks (40P01).
    const [listing] = await tx
      .select({
        id: listings.id,
        hostId: listings.hostId,
        title: listings.title,
        propertyType: listings.propertyType,
        city: listings.city,
        neighborhood: listings.neighborhood,
      })
      .from(listings)
      .where(eq(listings.id, initial.listingId))
      .for("update");

    if (!listing) {
      return { kind: "not_found" };
    }

    if (listing.hostId !== input.hostId) {
      return { kind: "forbidden" };
    }

    const [current] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, input.bookingId))
      .limit(1);

    if (!current) {
      return { kind: "not_found" };
    }

    if (current.status !== "confirmed") {
      return { kind: "invalid_state", status: current.status };
    }

    const [cancelledRow] = await tx
      .update(bookings)
      .set({
        status: "cancelled_by_host",
        cancelReason: trimmedReason,
        cancelPenaltyType: null,
        cancelPenaltyCents: null,
        cancelledAt: now,
        updatedAt: now,
      })
      .where(and(eq(bookings.id, current.id), eq(bookings.status, "confirmed")))
      .returning();

    if (!cancelledRow) {
      const [reloaded] = await tx
        .select({ status: bookings.status })
        .from(bookings)
        .where(eq(bookings.id, current.id))
        .limit(1);

      return {
        kind: "invalid_state",
        status: reloaded?.status ?? current.status,
      };
    }

    const participantRows = await tx
      .select({
        id: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
        email: users.email,
      })
      .from(users)
      .where(inArray(users.id, [listing.hostId, cancelledRow.guestId]));

    const hostUser = participantRows.find((row) => row.id === listing.hostId);
    const guestUser = participantRows.find((row) => row.id === cancelledRow.guestId);
    if (!hostUser || !guestUser) {
      throw new Error("Booking participant user record not found.");
    }

    const coverPhotoUrl = await fetchCoverPhotoUrl(tx, listing.id);

    return {
      kind: "cancelled",
      booking: {
        booking: cancelledRow,
        listing: {
          id: listing.id,
          title: listing.title,
          propertyType: listing.propertyType,
          city: listing.city,
          neighborhood: listing.neighborhood,
          coverPhotoUrl,
        },
        guest: {
          id: guestUser.id,
          fullName: guestUser.fullName,
          avatarUrl: guestUser.avatarUrl,
        },
      },
      cancelledNotification: {
        bookingId: cancelledRow.id,
        guestId: cancelledRow.guestId,
        guestEmail: guestUser.email,
        guestName: guestUser.fullName,
        hostName: hostUser.fullName,
        listingTitle: listing.title,
        checkIn: cancelledRow.checkIn,
        checkOut: cancelledRow.checkOut,
        nights: cancelledRow.nights,
        cancelReason: trimmedReason,
      },
    };
  });
}

export async function expireOverduePendingBookings(
  db: Database,
  now: Date = new Date(),
  options?: MaintenanceSweepOptions,
): Promise<ExpireOverduePendingBookingsResult> {
  assertValidDate(now, "Maintenance timestamp");
  const conditions = [eq(bookings.status, "pending"), lte(bookings.expiresAt, now)];
  if (options?.listingId !== undefined) {
    conditions.push(eq(bookings.listingId, options.listingId));
  }

  // Single atomic UPDATE ensures repeated maintenance sweeps are strictly idempotent.
  const expiredRows = await db
    .update(bookings)
    .set({
      status: "expired",
      updatedAt: now,
    })
    .where(and(...conditions))
    .returning();

  if (expiredRows.length === 0) {
    return {
      expiredCount: 0,
      notifications: [],
    };
  }

  const listingIds = Array.from(new Set(expiredRows.map((row) => row.listingId)));
  const guestIds = Array.from(new Set(expiredRows.map((row) => row.guestId)));

  const [listingRows, guestRows] = await Promise.all([
    db
      .select({
        id: listings.id,
        title: listings.title,
      })
      .from(listings)
      .where(inArray(listings.id, listingIds)),
    db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
      })
      .from(users)
      .where(inArray(users.id, guestIds)),
  ]);

  const listingTitleById = new Map(listingRows.map((row) => [row.id, row.title]));
  const guestById = new Map(guestRows.map((row) => [row.id, row]));

  const notifications: BookingExpiredNotificationRecord[] = expiredRows.map((row) => {
    const guest = guestById.get(row.guestId);
    const listingTitle = listingTitleById.get(row.listingId);
    if (!guest || listingTitle === undefined) {
      throw new Error("Expired booking participant or listing record not found.");
    }

    return {
      bookingId: row.id,
      guestId: row.guestId,
      guestEmail: guest.email,
      guestName: guest.fullName,
      listingTitle,
      checkIn: row.checkIn,
      checkOut: row.checkOut,
      nights: row.nights,
      expiresAt: row.expiresAt,
    };
  });

  return {
    expiredCount: expiredRows.length,
    notifications,
  };
}

export async function completePastConfirmedBookings(
  db: Database,
  now: Date = new Date(),
  options?: MaintenanceSweepOptions,
): Promise<CompletePastConfirmedBookingsResult> {
  assertValidDate(now, "Maintenance timestamp");
  const currentUtcDate = formatUtcDate(now);
  const conditions = [
    eq(bookings.status, "confirmed"),
    lt(bookings.checkOut, currentUtcDate),
  ];
  if (options?.listingId !== undefined) {
    conditions.push(eq(bookings.listingId, options.listingId));
  }

  // Single atomic UPDATE ensures post-checkout completion sweeps are strictly idempotent.
  const completedRows = await db
    .update(bookings)
    .set({
      status: "completed",
      updatedAt: now,
    })
    .where(and(...conditions))
    .returning();

  if (completedRows.length === 0) {
    return {
      completedCount: 0,
      notifications: [],
    };
  }

  const listingIds = Array.from(new Set(completedRows.map((row) => row.listingId)));
  const guestIds = Array.from(new Set(completedRows.map((row) => row.guestId)));

  const [listingRows, guestRows] = await Promise.all([
    db
      .select({
        id: listings.id,
        title: listings.title,
      })
      .from(listings)
      .where(inArray(listings.id, listingIds)),
    db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
      })
      .from(users)
      .where(inArray(users.id, guestIds)),
  ]);

  const listingTitleById = new Map(listingRows.map((row) => [row.id, row.title]));
  const guestById = new Map(guestRows.map((row) => [row.id, row]));

  const notifications: BookingCompletedNotificationRecord[] = completedRows.map((row) => {
    const guest = guestById.get(row.guestId);
    const listingTitle = listingTitleById.get(row.listingId);
    if (!guest || listingTitle === undefined) {
      throw new Error("Completed booking participant or listing record not found.");
    }

    return {
      bookingId: row.id,
      guestId: row.guestId,
      guestEmail: guest.email,
      guestName: guest.fullName,
      listingTitle,
      checkIn: row.checkIn,
      checkOut: row.checkOut,
      nights: row.nights,
    };
  });

  return {
    completedCount: completedRows.length,
    notifications,
  };
}
