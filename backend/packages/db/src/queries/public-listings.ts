import {
  diffNights,
  escapeLikePattern,
  getLastStayNight,
  getMonthDateBounds,
  type ListingAmenity,
  type PropertyType,
  type PublicListingSort,
} from "@mini-airbnb/core";
import { and, asc, desc, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import type { Database } from "../client.js";
import {
  blockedDates,
  listings,
  users,
  type ListingPhotoRow,
  type ListingRow,
} from "../schema.js";
import {
  defaultConfirmedDatesProvider,
  type ConfirmedDatesProvider,
} from "./calendar.js";
import {
  attachPhotosToListings,
  fetchOrderedPhotos,
  type ListingWithPhotos,
} from "./listings.js";

export interface PublicListingSearchFilters {
  readonly q?: string;
  readonly checkIn?: string;
  readonly checkOut?: string;
  readonly guests?: number;
  readonly minPriceCents?: number;
  readonly maxPriceCents?: number;
  readonly propertyType?: PropertyType;
  readonly amenities?: readonly ListingAmenity[];
  readonly sort?: PublicListingSort;
}

export interface PublicListingHostSummary {
  readonly id: string;
  readonly fullName: string;
  readonly avatarUrl: string | null;
}

export interface PublicListingDetailRecord {
  readonly listing: ListingRow;
  readonly photos: ListingPhotoRow[];
  readonly host: PublicListingHostSummary;
  readonly month: string;
  readonly unavailableDates: string[];
}

export interface PublicListingQuoteContext {
  readonly listing: ListingRow;
  readonly unavailableDates: string[];
}

function resolveOrderBy(sort: PublicListingSort): SQL[] {
  switch (sort) {
    case "price_asc":
      return [
        asc(listings.nightlyPriceCents),
        desc(listings.createdAt),
        desc(listings.id),
      ];
    case "price_desc":
      return [
        desc(listings.nightlyPriceCents),
        desc(listings.createdAt),
        desc(listings.id),
      ];
    case "rating_desc":
      return [
        sql`${listings.avgRating} DESC NULLS LAST`,
        desc(listings.reviewCount),
        desc(listings.createdAt),
        desc(listings.id),
      ];
    case "newest":
      return [desc(listings.createdAt), desc(listings.id)];
  }
}

function mergeSortedUnavailableDates(
  blockedRows: readonly { readonly blockedDate: string }[],
  confirmedDates: ReadonlySet<string>,
  startDate: string,
  endDate: string,
): string[] {
  const merged = new Set<string>();
  for (const row of blockedRows) {
    if (row.blockedDate >= startDate && row.blockedDate <= endDate) {
      merged.add(row.blockedDate);
    }
  }
  for (const date of confirmedDates) {
    if (date >= startDate && date <= endDate) {
      merged.add(date);
    }
  }
  return Array.from(merged).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export async function searchPublishedListingsWithPhotos(
  db: Database,
  filters: PublicListingSearchFilters = {},
  confirmedDatesProvider: ConfirmedDatesProvider = defaultConfirmedDatesProvider,
): Promise<ListingWithPhotos[]> {
  if ((filters.checkIn !== undefined) !== (filters.checkOut !== undefined)) {
    throw new RangeError("checkIn and checkOut must both be provided together.");
  }

  const conditions: SQL[] = [eq(listings.status, "published")];

  const trimmedQuery = filters.q?.trim();
  if (trimmedQuery && trimmedQuery.length > 0) {
    const pattern = `%${escapeLikePattern(trimmedQuery)}%`;
    conditions.push(
      sql`(${listings.city} ILIKE ${pattern} ESCAPE '\\' OR ${listings.neighborhood} ILIKE ${pattern} ESCAPE '\\' OR ${listings.title} ILIKE ${pattern} ESCAPE '\\')`,
    );
  }

  if (filters.guests !== undefined) {
    conditions.push(gte(listings.maxGuests, filters.guests));
  }

  if (filters.minPriceCents !== undefined) {
    conditions.push(gte(listings.nightlyPriceCents, filters.minPriceCents));
  }

  if (filters.maxPriceCents !== undefined) {
    conditions.push(lte(listings.nightlyPriceCents, filters.maxPriceCents));
  }

  if (filters.propertyType !== undefined) {
    conditions.push(eq(listings.propertyType, filters.propertyType));
  }

  if (filters.amenities !== undefined && filters.amenities.length > 0) {
    const amenityParams = sql.join(
      filters.amenities.map((amenity) => sql`${amenity}`),
      sql`, `,
    );
    conditions.push(sql`${listings.amenities} @> ARRAY[${amenityParams}]::text[]`);
  }

  let stayRange: { readonly checkIn: string; readonly lastNight: string } | null = null;
  if (filters.checkIn !== undefined && filters.checkOut !== undefined) {
    const nights = diffNights(filters.checkIn, filters.checkOut);
    const lastNight = getLastStayNight(filters.checkIn, filters.checkOut);
    stayRange = { checkIn: filters.checkIn, lastNight };

    conditions.push(lte(listings.minNights, nights));
    // Half-open [checkIn, checkOut): a block on checkOut does not block a stay ending that morning.
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1
        FROM ${blockedDates}
        WHERE ${blockedDates.listingId} = ${listings.id}
          AND ${blockedDates.blockedDate} >= ${filters.checkIn}
          AND ${blockedDates.blockedDate} < ${filters.checkOut}
      )`,
    );
  }

  const candidateRows = await db
    .select()
    .from(listings)
    .where(and(...conditions))
    .orderBy(...resolveOrderBy(filters.sort ?? "newest"));

  if (candidateRows.length === 0) {
    return [];
  }

  let availableRows = candidateRows;
  if (stayRange !== null) {
    // Filter candidates through the ConfirmedDatesProvider contract.
    const filtered: ListingRow[] = [];
    for (const row of candidateRows) {
      const confirmedDates = await confirmedDatesProvider(db, {
        listingId: row.id,
        startDate: stayRange.checkIn,
        endDate: stayRange.lastNight,
      });

      let hasConfirmedOverlap = false;
      for (const date of confirmedDates) {
        if (date >= stayRange.checkIn && date <= stayRange.lastNight) {
          hasConfirmedOverlap = true;
          break;
        }
      }

      if (!hasConfirmedOverlap) {
        filtered.push(row);
      }
    }
    availableRows = filtered;
  }

  return attachPhotosToListings(db, availableRows);
}

export async function findPublishedListingDetailById(
  db: Database,
  listingId: string,
  month: string,
  confirmedDatesProvider: ConfirmedDatesProvider = defaultConfirmedDatesProvider,
): Promise<PublicListingDetailRecord | null> {
  const { startDate, endDate } = getMonthDateBounds(month);

  // Project only public host columns so email, phone, and password_hash never leave PostgreSQL.
  const [row] = await db
    .select({
      listing: listings,
      host: {
        id: users.id,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
      },
    })
    .from(listings)
    .innerJoin(users, eq(listings.hostId, users.id))
    .where(and(eq(listings.id, listingId), eq(listings.status, "published")))
    .limit(1);

  if (!row) {
    return null;
  }

  const photos = await fetchOrderedPhotos(db, listingId);

  // Project only blockedDate so private host block reasons are never returned on public detail.
  const blockedRows = await db
    .select({ blockedDate: blockedDates.blockedDate })
    .from(blockedDates)
    .where(
      and(
        eq(blockedDates.listingId, listingId),
        gte(blockedDates.blockedDate, startDate),
        lte(blockedDates.blockedDate, endDate),
      ),
    )
    .orderBy(asc(blockedDates.blockedDate));

  const confirmedDates = await confirmedDatesProvider(db, {
    listingId,
    startDate,
    endDate,
  });

  return {
    listing: row.listing,
    photos,
    host: row.host,
    month,
    unavailableDates: mergeSortedUnavailableDates(
      blockedRows,
      confirmedDates,
      startDate,
      endDate,
    ),
  };
}

export async function findPublishedListingQuoteContext(
  db: Database,
  listingId: string,
  checkIn: string,
  checkOut: string,
  confirmedDatesProvider: ConfirmedDatesProvider = defaultConfirmedDatesProvider,
): Promise<PublicListingQuoteContext | null> {
  const lastNight = getLastStayNight(checkIn, checkOut);

  const [listing] = await db
    .select()
    .from(listings)
    .where(and(eq(listings.id, listingId), eq(listings.status, "published")))
    .limit(1);

  if (!listing) {
    return null;
  }

  const blockedRows = await db
    .select({ blockedDate: blockedDates.blockedDate })
    .from(blockedDates)
    .where(
      and(
        eq(blockedDates.listingId, listingId),
        gte(blockedDates.blockedDate, checkIn),
        lte(blockedDates.blockedDate, lastNight),
      ),
    )
    .orderBy(asc(blockedDates.blockedDate));

  const confirmedDates = await confirmedDatesProvider(db, {
    listingId,
    startDate: checkIn,
    endDate: lastNight,
  });

  return {
    listing,
    unavailableDates: mergeSortedUnavailableDates(
      blockedRows,
      confirmedDates,
      checkIn,
      lastNight,
    ),
  };
}
