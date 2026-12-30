import {
  calculateBookingExpiresAt,
  diffNights,
  getLastStayNight,
  isCheckInInFutureUtc,
  type ListingStatus,
  type PropertyType,
} from "@mini-airbnb/core";
import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
import type { Database } from "../client.js";
import {
  blockedDates,
  bookings,
  listingPhotos,
  listings,
  users,
  type BookingRow,
} from "../schema.js";
import {
  defaultConfirmedDatesProvider,
  type ConfirmedDatesProvider,
} from "./calendar.js";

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

export interface GuestBookingDetailRecord {
  readonly booking: BookingRow;
  readonly listing: BookingListingSummaryRecord;
  readonly host: BookingHostSummaryRecord;
}

export type GuestBookingSummaryRecord = GuestBookingDetailRecord;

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
      },
      hostEmail: hostRow.email,
      guestName: guestRow.fullName,
    };
  });
}

export async function listGuestBookings(
  db: Database,
  guestId: string,
): Promise<GuestBookingSummaryRecord[]> {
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
    .where(eq(bookings.guestId, guestId))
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
  // Project only public listing and host columns so private address, instructions, email, and phone stay hidden while pending.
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

  return {
    booking: row.booking,
    listing: {
      ...row.listing,
      coverPhotoUrl,
    },
    host: row.host,
  };
}
