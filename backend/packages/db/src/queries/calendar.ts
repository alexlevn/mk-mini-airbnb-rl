import {
  buildCalendarMonthDays,
  expandHalfOpenNights,
  expandInclusiveDateRange,
  getMonthDateBounds,
  type CalendarMonthDay,
} from "@mini-airbnb/core";
import { and, asc, eq, gt, gte, lte, sql } from "drizzle-orm";
import type { Database } from "../client.js";
import {
  blockedDates,
  bookings,
  listings,
  type BlockedDateRow,
  type ListingRow,
} from "../schema.js";

export interface ConfirmedDatesQuery {
  readonly listingId: string;
  readonly startDate: string;
  readonly endDate: string;
}

export type ConfirmedDatesProvider = (
  db: Database,
  query: ConfirmedDatesQuery,
) => Promise<ReadonlySet<string>>;

// Half-open [check_in, check_out) overlaps inclusive [startDate, endDate] iff check_in <= endDate AND check_out > startDate.
export async function queryConfirmedBookingDatesForListing(
  db: Database,
  query: ConfirmedDatesQuery,
): Promise<ReadonlySet<string>> {
  const rows = await db
    .select({
      checkIn: bookings.checkIn,
      checkOut: bookings.checkOut,
    })
    .from(bookings)
    .where(
      and(
        eq(bookings.listingId, query.listingId),
        eq(bookings.status, "confirmed"),
        lte(bookings.checkIn, query.endDate),
        gt(bookings.checkOut, query.startDate),
      ),
    );

  const confirmedDates = new Set<string>();
  for (const row of rows) {
    for (const night of expandHalfOpenNights(row.checkIn, row.checkOut)) {
      if (night >= query.startDate && night <= query.endDate) {
        confirmedDates.add(night);
      }
    }
  }

  return confirmedDates;
}

export const defaultConfirmedDatesProvider: ConfirmedDatesProvider = (db, query) =>
  queryConfirmedBookingDatesForListing(db, query);

export interface BlockHostListingDatesInput {
  readonly listingId: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly reason: string | null;
}

export interface UnblockHostListingDatesInput {
  readonly listingId: string;
  readonly startDate: string;
  readonly endDate: string;
}

export type GetHostListingCalendarMonthResult =
  | {
      readonly kind: "ok";
      readonly listing: ListingRow;
      readonly month: string;
      readonly days: CalendarMonthDay[];
    }
  | { readonly kind: "not_found" };

export type BlockHostListingDatesResult =
  | {
      readonly kind: "blocked";
      readonly listing: ListingRow;
      readonly blockedDates: BlockedDateRow[];
    }
  | { readonly kind: "not_found" }
  | {
      readonly kind: "confirmed_conflict";
      readonly conflictingDates: string[];
    };

export type UnblockHostListingDatesResult =
  | {
      readonly kind: "unblocked";
      readonly listing: ListingRow;
      readonly unblockedDates: string[];
    }
  | { readonly kind: "not_found" }
  | {
      readonly kind: "confirmed_conflict";
      readonly conflictingDates: string[];
    };

export async function findListingHostId(
  db: Database,
  listingId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ hostId: listings.hostId })
    .from(listings)
    .where(eq(listings.id, listingId))
    .limit(1);

  return row?.hostId ?? null;
}

export async function getHostListingCalendarMonth(
  db: Database,
  listingId: string,
  month: string,
  confirmedDatesProvider: ConfirmedDatesProvider = defaultConfirmedDatesProvider,
): Promise<GetHostListingCalendarMonthResult> {
  const { startDate, endDate } = getMonthDateBounds(month);

  const [listing] = await db
    .select()
    .from(listings)
    .where(eq(listings.id, listingId))
    .limit(1);

  if (!listing) {
    return { kind: "not_found" };
  }

  const blockedRows = await db
    .select()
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

  const blockedByDate = new Map<string, string | null>(
    blockedRows.map((row) => [row.blockedDate, row.reason]),
  );

  return {
    kind: "ok",
    listing,
    month,
    days: buildCalendarMonthDays(month, blockedByDate, confirmedDates),
  };
}

export async function blockHostListingDates(
  db: Database,
  input: BlockHostListingDatesInput,
  confirmedDatesProvider: ConfirmedDatesProvider = defaultConfirmedDatesProvider,
): Promise<BlockHostListingDatesResult> {
  const targetDates = expandInclusiveDateRange(input.startDate, input.endDate);

  return db.transaction(async (tx) => {
    // Lock the parent listing row so concurrent calendar edits and booking confirmations serialize.
    const [listing] = await tx
      .select()
      .from(listings)
      .where(eq(listings.id, input.listingId))
      .for("update");

    if (!listing) {
      return { kind: "not_found" };
    }

    const confirmedDates = await confirmedDatesProvider(tx, {
      listingId: input.listingId,
      startDate: input.startDate,
      endDate: input.endDate,
    });

    const conflictingDates = targetDates.filter((date) => confirmedDates.has(date));
    if (conflictingDates.length > 0) {
      return {
        kind: "confirmed_conflict",
        conflictingDates,
      };
    }

    await tx
      .insert(blockedDates)
      .values(
        targetDates.map((blockedDate) => ({
          listingId: input.listingId,
          blockedDate,
          reason: input.reason,
        })),
      )
      .onConflictDoUpdate({
        target: [blockedDates.listingId, blockedDates.blockedDate],
        set: {
          reason: sql`excluded.reason`,
        },
      });

    const rows = await tx
      .select()
      .from(blockedDates)
      .where(
        and(
          eq(blockedDates.listingId, input.listingId),
          gte(blockedDates.blockedDate, input.startDate),
          lte(blockedDates.blockedDate, input.endDate),
        ),
      )
      .orderBy(asc(blockedDates.blockedDate));

    return {
      kind: "blocked",
      listing,
      blockedDates: rows,
    };
  });
}

export async function unblockHostListingDates(
  db: Database,
  input: UnblockHostListingDatesInput,
  confirmedDatesProvider: ConfirmedDatesProvider = defaultConfirmedDatesProvider,
): Promise<UnblockHostListingDatesResult> {
  const targetDates = expandInclusiveDateRange(input.startDate, input.endDate);

  return db.transaction(async (tx) => {
    // Lock the parent listing row so unblocking never races with a confirmed booking write.
    const [listing] = await tx
      .select()
      .from(listings)
      .where(eq(listings.id, input.listingId))
      .for("update");

    if (!listing) {
      return { kind: "not_found" };
    }

    const confirmedDates = await confirmedDatesProvider(tx, {
      listingId: input.listingId,
      startDate: input.startDate,
      endDate: input.endDate,
    });

    const conflictingDates = targetDates.filter((date) => confirmedDates.has(date));
    if (conflictingDates.length > 0) {
      return {
        kind: "confirmed_conflict",
        conflictingDates,
      };
    }

    const deletedRows = await tx
      .delete(blockedDates)
      .where(
        and(
          eq(blockedDates.listingId, input.listingId),
          gte(blockedDates.blockedDate, input.startDate),
          lte(blockedDates.blockedDate, input.endDate),
        ),
      )
      .returning({ blockedDate: blockedDates.blockedDate });

    const unblockedDates = deletedRows
      .map((row) => row.blockedDate)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    return {
      kind: "unblocked",
      listing,
      unblockedDates,
    };
  });
}
