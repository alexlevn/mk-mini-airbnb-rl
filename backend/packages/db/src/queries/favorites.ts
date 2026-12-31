import { and, desc, eq, inArray } from "drizzle-orm";
import type { Database } from "../client.js";
import { favorites, listings } from "../schema.js";
import {
  attachPhotosToListings,
  fetchOrderedPhotos,
  type ListingWithPhotos,
} from "./listings.js";

export interface FavoriteListingRecord {
  readonly listingWithPhotos: ListingWithPhotos;
  readonly favoritedAt: Date;
}

export interface AddFavoriteInput {
  readonly userId: string;
  readonly listingId: string;
  readonly now?: Date;
}

export type AddFavoriteResult =
  | { readonly kind: "not_found" }
  | { readonly kind: "ok"; readonly favorite: FavoriteListingRecord };

export interface RemoveFavoriteInput {
  readonly userId: string;
  readonly listingId: string;
}

export interface RemoveFavoriteResult {
  readonly removed: boolean;
}

function assertValidDate(date: Date, label: string): void {
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`${label} must be a valid Date.`);
  }
}

export async function getFavoriteListingIdsForUser(
  db: Database,
  userId: string,
  listingIds?: readonly string[],
): Promise<Set<string>> {
  if (listingIds !== undefined && listingIds.length === 0) {
    return new Set<string>();
  }

  const whereClause =
    listingIds === undefined
      ? eq(favorites.userId, userId)
      : and(
          eq(favorites.userId, userId),
          inArray(favorites.listingId, Array.from(new Set(listingIds))),
        );

  const rows = await db
    .select({ listingId: favorites.listingId })
    .from(favorites)
    .where(whereClause);

  return new Set(rows.map((row) => row.listingId));
}

export async function listUserFavorites(
  db: Database,
  userId: string,
): Promise<FavoriteListingRecord[]> {
  const rows = await db
    .select({
      listing: listings,
      favoritedAt: favorites.createdAt,
    })
    .from(favorites)
    .innerJoin(listings, eq(favorites.listingId, listings.id))
    .where(and(eq(favorites.userId, userId), eq(listings.status, "published")))
    .orderBy(desc(favorites.createdAt), desc(listings.id));

  if (rows.length === 0) {
    return [];
  }

  const favoritedAtByListingId = new Map<string, Date>();
  for (const row of rows) {
    favoritedAtByListingId.set(row.listing.id, row.favoritedAt);
  }

  const listingsWithPhotos = await attachPhotosToListings(
    db,
    rows.map((row) => row.listing),
  );

  return listingsWithPhotos.map((listingWithPhotos) => {
    const favoritedAt = favoritedAtByListingId.get(listingWithPhotos.listing.id);
    if (!favoritedAt) {
      throw new Error("Favorite timestamp missing for hydrated listing.");
    }
    return {
      listingWithPhotos,
      favoritedAt,
    };
  });
}

export async function addFavorite(
  db: Database,
  input: AddFavoriteInput,
): Promise<AddFavoriteResult> {
  const effectiveNow = input.now ?? new Date();
  assertValidDate(effectiveNow, "Favorite timestamp");

  const [listing] = await db
    .select()
    .from(listings)
    .where(
      and(eq(listings.id, input.listingId), eq(listings.status, "published")),
    )
    .limit(1);

  if (!listing) {
    return { kind: "not_found" };
  }

  const [inserted] = await db
    .insert(favorites)
    .values({
      userId: input.userId,
      listingId: input.listingId,
      createdAt: effectiveNow,
    })
    .onConflictDoNothing({ target: [favorites.userId, favorites.listingId] })
    .returning({ createdAt: favorites.createdAt });

  let favoritedAt = inserted?.createdAt;
  if (!favoritedAt) {
    const [existing] = await db
      .select({ createdAt: favorites.createdAt })
      .from(favorites)
      .where(
        and(
          eq(favorites.userId, input.userId),
          eq(favorites.listingId, input.listingId),
        ),
      )
      .limit(1);
    favoritedAt = existing?.createdAt ?? effectiveNow;
  }

  const photos = await fetchOrderedPhotos(db, listing.id);

  return {
    kind: "ok",
    favorite: {
      listingWithPhotos: {
        listing,
        photos,
      },
      favoritedAt,
    },
  };
}

export async function removeFavorite(
  db: Database,
  input: RemoveFavoriteInput,
): Promise<RemoveFavoriteResult> {
  const deleted = await db
    .delete(favorites)
    .where(
      and(
        eq(favorites.userId, input.userId),
        eq(favorites.listingId, input.listingId),
      ),
    )
    .returning({ listingId: favorites.listingId });

  return { removed: deleted.length > 0 };
}
