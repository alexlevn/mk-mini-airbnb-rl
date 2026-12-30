import {
  MAX_LISTING_PHOTOS,
  evaluatePublishRequirements,
  type CancellationPolicy,
  type HostMutableListingStatus,
  type ListingAmenity,
  type PropertyType,
  type PublishCandidate,
  type PublishRequirementIssue,
} from "@mini-airbnb/core";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database, DbTransaction } from "../client.js";
import {
  listingPhotos,
  listings,
  type ListingPhotoRow,
  type ListingRow,
} from "../schema.js";

export interface ListingWithPhotos {
  readonly listing: ListingRow;
  readonly photos: ListingPhotoRow[];
}

export interface CreateListingInput {
  readonly hostId: string;
  readonly title: string;
  readonly description: string;
  readonly propertyType: PropertyType;
  readonly city: string;
  readonly neighborhood: string;
  readonly fullAddress: string;
  readonly checkInInstructions: string | null;
  readonly houseRules: string | null;
  readonly maxGuests: number;
  readonly bedrooms: number;
  readonly beds: number;
  readonly bathrooms: number;
  readonly amenities: ListingAmenity[];
  readonly nightlyPriceCents: number;
  readonly cleaningFeeCents: number;
  readonly minNights: number;
  readonly cancellationPolicy: CancellationPolicy;
}

export interface UpdateListingFieldsPatch {
  readonly title?: string;
  readonly description?: string;
  readonly propertyType?: PropertyType;
  readonly city?: string;
  readonly neighborhood?: string;
  readonly fullAddress?: string;
  readonly checkInInstructions?: string | null;
  readonly houseRules?: string | null;
  readonly maxGuests?: number;
  readonly bedrooms?: number;
  readonly beds?: number;
  readonly bathrooms?: number;
  readonly amenities?: ListingAmenity[];
  readonly nightlyPriceCents?: number;
  readonly cleaningFeeCents?: number;
  readonly minNights?: number;
  readonly cancellationPolicy?: CancellationPolicy;
}

export type UpdateListingFieldsResult =
  | { readonly kind: "updated"; readonly listingWithPhotos: ListingWithPhotos }
  | { readonly kind: "not_found" }
  | {
      readonly kind: "publish_requirements_not_met";
      readonly missingFields: string[];
      readonly issues: PublishRequirementIssue[];
    };

export type UpdateListingStatusResult =
  | { readonly kind: "updated"; readonly listingWithPhotos: ListingWithPhotos }
  | { readonly kind: "not_found" }
  | { readonly kind: "suspended" }
  | {
      readonly kind: "publish_requirements_not_met";
      readonly missingFields: string[];
      readonly issues: PublishRequirementIssue[];
    };

export type AddListingPhotoResult =
  | {
      readonly kind: "created";
      readonly photo: ListingPhotoRow;
      readonly listingWithPhotos: ListingWithPhotos;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "limit_exceeded" };

export type ReorderListingPhotosResult =
  | { readonly kind: "updated"; readonly listingWithPhotos: ListingWithPhotos }
  | { readonly kind: "not_found" }
  | { readonly kind: "invalid_photo_set" };

export type SetListingCoverResult =
  | { readonly kind: "updated"; readonly listingWithPhotos: ListingWithPhotos }
  | { readonly kind: "not_found" }
  | { readonly kind: "photo_not_found" };

export type DeleteListingPhotoResult =
  | {
      readonly kind: "deleted";
      readonly deletedUrl: string;
      readonly listingWithPhotos: ListingWithPhotos;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "photo_not_found" }
  | { readonly kind: "last_photo_published" };

function toPublishCandidate(
  row: ListingRow,
  patch: UpdateListingFieldsPatch = {},
): PublishCandidate {
  return {
    title: patch.title ?? row.title,
    description: patch.description ?? row.description,
    propertyType: patch.propertyType ?? row.propertyType,
    city: patch.city ?? row.city,
    neighborhood: patch.neighborhood ?? row.neighborhood,
    fullAddress: patch.fullAddress ?? row.fullAddress,
    maxGuests: patch.maxGuests ?? row.maxGuests,
    bedrooms: patch.bedrooms ?? row.bedrooms,
    beds: patch.beds ?? row.beds,
    bathrooms: patch.bathrooms ?? Number(row.bathrooms),
    nightlyPriceCents: patch.nightlyPriceCents ?? row.nightlyPriceCents,
    cleaningFeeCents: patch.cleaningFeeCents ?? row.cleaningFeeCents,
    minNights: patch.minNights ?? row.minNights,
  };
}

export async function fetchOrderedPhotos(
  db: Database,
  listingId: string,
): Promise<ListingPhotoRow[]> {
  return db
    .select()
    .from(listingPhotos)
    .where(eq(listingPhotos.listingId, listingId))
    .orderBy(
      asc(listingPhotos.sortOrder),
      asc(listingPhotos.createdAt),
      asc(listingPhotos.id),
    );
}

export async function attachPhotosToListings(
  db: Database,
  listingRows: readonly ListingRow[],
): Promise<ListingWithPhotos[]> {
  if (listingRows.length === 0) {
    return [];
  }

  const listingIds = listingRows.map((row) => row.id);
  const allPhotos = await db
    .select()
    .from(listingPhotos)
    .where(inArray(listingPhotos.listingId, listingIds))
    .orderBy(
      asc(listingPhotos.sortOrder),
      asc(listingPhotos.createdAt),
      asc(listingPhotos.id),
    );

  const photosByListingId = new Map<string, ListingPhotoRow[]>();
  for (const photo of allPhotos) {
    const bucket = photosByListingId.get(photo.listingId);
    if (bucket) {
      bucket.push(photo);
    } else {
      photosByListingId.set(photo.listingId, [photo]);
    }
  }

  return listingRows.map((listing) => ({
    listing,
    photos: photosByListingId.get(listing.id) ?? [],
  }));
}

// Single CASE UPDATE compacts or reorders sort_order atomically without issuing per-row queries.
async function applyPhotoOrder(
  tx: DbTransaction,
  listingId: string,
  orderedPhotoIds: readonly string[],
): Promise<void> {
  if (orderedPhotoIds.length === 0) {
    return;
  }

  const cases = sql.join(
    orderedPhotoIds.map(
      (id, index) => sql`WHEN ${listingPhotos.id} = ${id}::uuid THEN ${index}::integer`,
    ),
    sql` `,
  );

  await tx
    .update(listingPhotos)
    .set({
      sortOrder: sql`CASE ${cases} ELSE ${listingPhotos.sortOrder} END`,
    })
    .where(eq(listingPhotos.listingId, listingId));
}

export async function createListing(
  db: Database,
  input: CreateListingInput,
  now: Date = new Date(),
): Promise<ListingWithPhotos> {
  const [created] = await db
    .insert(listings)
    .values({
      hostId: input.hostId,
      title: input.title,
      description: input.description,
      propertyType: input.propertyType,
      city: input.city,
      neighborhood: input.neighborhood,
      fullAddress: input.fullAddress,
      checkInInstructions: input.checkInInstructions,
      houseRules: input.houseRules,
      maxGuests: input.maxGuests,
      bedrooms: input.bedrooms,
      beds: input.beds,
      bathrooms: input.bathrooms.toFixed(1),
      amenities: input.amenities,
      nightlyPriceCents: input.nightlyPriceCents,
      cleaningFeeCents: input.cleaningFeeCents,
      minNights: input.minNights,
      cancellationPolicy: input.cancellationPolicy,
      status: "draft",
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  if (!created) {
    throw new Error("Failed to insert listing row.");
  }

  return {
    listing: created,
    photos: [],
  };
}

export async function findListingsByHostId(
  db: Database,
  hostId: string,
): Promise<ListingWithPhotos[]> {
  const rows = await db
    .select()
    .from(listings)
    .where(eq(listings.hostId, hostId))
    .orderBy(desc(listings.updatedAt), desc(listings.createdAt), desc(listings.id));

  return attachPhotosToListings(db, rows);
}

export async function findListingWithPhotosById(
  db: Database,
  listingId: string,
): Promise<ListingWithPhotos | null> {
  const [listing] = await db
    .select()
    .from(listings)
    .where(eq(listings.id, listingId))
    .limit(1);

  if (!listing) {
    return null;
  }

  const photos = await fetchOrderedPhotos(db, listing.id);
  return { listing, photos };
}

export async function findPublishedListingsWithPhotos(
  db: Database,
): Promise<ListingWithPhotos[]> {
  const rows = await db
    .select()
    .from(listings)
    .where(eq(listings.status, "published"))
    .orderBy(desc(listings.createdAt), desc(listings.id));

  return attachPhotosToListings(db, rows);
}

export async function updateListingFields(
  db: Database,
  listingId: string,
  patch: UpdateListingFieldsPatch,
  now: Date = new Date(),
): Promise<UpdateListingFieldsResult> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(listings)
      .where(eq(listings.id, listingId))
      .for("update");

    if (!current) {
      return { kind: "not_found" };
    }

    const photos = await fetchOrderedPhotos(tx, listingId);

    if (current.status === "published") {
      const check = evaluatePublishRequirements(
        toPublishCandidate(current, patch),
        photos.length,
      );
      if (!check.ok) {
        return {
          kind: "publish_requirements_not_met",
          missingFields: check.missingFields,
          issues: check.issues,
        };
      }
    }

    const updates: Partial<typeof listings.$inferInsert> = {
      updatedAt: now,
    };

    if (patch.title !== undefined) {
      updates.title = patch.title;
    }
    if (patch.description !== undefined) {
      updates.description = patch.description;
    }
    if (patch.propertyType !== undefined) {
      updates.propertyType = patch.propertyType;
    }
    if (patch.city !== undefined) {
      updates.city = patch.city;
    }
    if (patch.neighborhood !== undefined) {
      updates.neighborhood = patch.neighborhood;
    }
    if (patch.fullAddress !== undefined) {
      updates.fullAddress = patch.fullAddress;
    }
    if (patch.checkInInstructions !== undefined) {
      updates.checkInInstructions = patch.checkInInstructions;
    }
    if (patch.houseRules !== undefined) {
      updates.houseRules = patch.houseRules;
    }
    if (patch.maxGuests !== undefined) {
      updates.maxGuests = patch.maxGuests;
    }
    if (patch.bedrooms !== undefined) {
      updates.bedrooms = patch.bedrooms;
    }
    if (patch.beds !== undefined) {
      updates.beds = patch.beds;
    }
    if (patch.bathrooms !== undefined) {
      updates.bathrooms = patch.bathrooms.toFixed(1);
    }
    if (patch.amenities !== undefined) {
      updates.amenities = patch.amenities;
    }
    if (patch.nightlyPriceCents !== undefined) {
      updates.nightlyPriceCents = patch.nightlyPriceCents;
    }
    if (patch.cleaningFeeCents !== undefined) {
      updates.cleaningFeeCents = patch.cleaningFeeCents;
    }
    if (patch.minNights !== undefined) {
      updates.minNights = patch.minNights;
    }
    if (patch.cancellationPolicy !== undefined) {
      updates.cancellationPolicy = patch.cancellationPolicy;
    }

    const [updated] = await tx
      .update(listings)
      .set(updates)
      .where(eq(listings.id, listingId))
      .returning();

    if (!updated) {
      return { kind: "not_found" };
    }

    return {
      kind: "updated",
      listingWithPhotos: { listing: updated, photos },
    };
  });
}

export async function updateListingStatus(
  db: Database,
  listingId: string,
  status: HostMutableListingStatus,
  now: Date = new Date(),
): Promise<UpdateListingStatusResult> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(listings)
      .where(eq(listings.id, listingId))
      .for("update");

    if (!current) {
      return { kind: "not_found" };
    }

    if (current.status === "suspended") {
      return { kind: "suspended" };
    }

    const photos = await fetchOrderedPhotos(tx, listingId);

    if (status === "published") {
      const check = evaluatePublishRequirements(
        toPublishCandidate(current),
        photos.length,
      );
      if (!check.ok) {
        return {
          kind: "publish_requirements_not_met",
          missingFields: check.missingFields,
          issues: check.issues,
        };
      }
    }

    const [updated] = await tx
      .update(listings)
      .set({
        status,
        updatedAt: now,
      })
      .where(eq(listings.id, listingId))
      .returning();

    if (!updated) {
      return { kind: "not_found" };
    }

    return {
      kind: "updated",
      listingWithPhotos: { listing: updated, photos },
    };
  });
}

export async function addListingPhoto(
  db: Database,
  listingId: string,
  url: string,
  now: Date = new Date(),
): Promise<AddListingPhotoResult> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(listings)
      .where(eq(listings.id, listingId))
      .for("update");

    if (!current) {
      return { kind: "not_found" };
    }

    const [countRow] = await tx
      .select({
        count: sql<number>`count(*)::integer`.mapWith(Number),
      })
      .from(listingPhotos)
      .where(eq(listingPhotos.listingId, listingId));

    const existingCount = countRow?.count ?? 0;
    if (existingCount >= MAX_LISTING_PHOTOS) {
      return { kind: "limit_exceeded" };
    }

    const [insertedPhoto] = await tx
      .insert(listingPhotos)
      .values({
        listingId,
        url,
        sortOrder: existingCount,
        createdAt: now,
      })
      .returning();

    if (!insertedPhoto) {
      throw new Error("Failed to insert listing photo row.");
    }

    const [updatedListing] = await tx
      .update(listings)
      .set({ updatedAt: now })
      .where(eq(listings.id, listingId))
      .returning();

    if (!updatedListing) {
      return { kind: "not_found" };
    }

    const photos = await fetchOrderedPhotos(tx, listingId);
    return {
      kind: "created",
      photo: insertedPhoto,
      listingWithPhotos: { listing: updatedListing, photos },
    };
  });
}

export async function reorderListingPhotos(
  db: Database,
  listingId: string,
  photoIds: readonly string[],
  now: Date = new Date(),
): Promise<ReorderListingPhotosResult> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(listings)
      .where(eq(listings.id, listingId))
      .for("update");

    if (!current) {
      return { kind: "not_found" };
    }

    const existingPhotos = await fetchOrderedPhotos(tx, listingId);
    const existingIds = new Set(existingPhotos.map((photo) => photo.id));
    const requestedIds = new Set(photoIds);

    if (
      photoIds.length === 0 ||
      photoIds.length !== existingPhotos.length ||
      requestedIds.size !== existingIds.size ||
      photoIds.some((id) => !existingIds.has(id))
    ) {
      return { kind: "invalid_photo_set" };
    }

    await applyPhotoOrder(tx, listingId, photoIds);

    const [updatedListing] = await tx
      .update(listings)
      .set({ updatedAt: now })
      .where(eq(listings.id, listingId))
      .returning();

    if (!updatedListing) {
      return { kind: "not_found" };
    }

    const photos = await fetchOrderedPhotos(tx, listingId);
    return {
      kind: "updated",
      listingWithPhotos: { listing: updatedListing, photos },
    };
  });
}

export async function setListingCoverPhoto(
  db: Database,
  listingId: string,
  photoId: string,
  now: Date = new Date(),
): Promise<SetListingCoverResult> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(listings)
      .where(eq(listings.id, listingId))
      .for("update");

    if (!current) {
      return { kind: "not_found" };
    }

    const existingPhotos = await fetchOrderedPhotos(tx, listingId);
    if (!existingPhotos.some((photo) => photo.id === photoId)) {
      return { kind: "photo_not_found" };
    }

    const reorderedIds = [
      photoId,
      ...existingPhotos.filter((photo) => photo.id !== photoId).map((photo) => photo.id),
    ];

    await applyPhotoOrder(tx, listingId, reorderedIds);

    const [updatedListing] = await tx
      .update(listings)
      .set({ updatedAt: now })
      .where(eq(listings.id, listingId))
      .returning();

    if (!updatedListing) {
      return { kind: "not_found" };
    }

    const photos = await fetchOrderedPhotos(tx, listingId);
    return {
      kind: "updated",
      listingWithPhotos: { listing: updatedListing, photos },
    };
  });
}

export async function deleteListingPhoto(
  db: Database,
  listingId: string,
  photoId: string,
  now: Date = new Date(),
): Promise<DeleteListingPhotoResult> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(listings)
      .where(eq(listings.id, listingId))
      .for("update");

    if (!current) {
      return { kind: "not_found" };
    }

    const existingPhotos = await fetchOrderedPhotos(tx, listingId);
    const target = existingPhotos.find((photo) => photo.id === photoId);
    if (!target) {
      return { kind: "photo_not_found" };
    }

    if (current.status === "published" && existingPhotos.length <= 1) {
      return { kind: "last_photo_published" };
    }

    await tx
      .delete(listingPhotos)
      .where(and(eq(listingPhotos.id, photoId), eq(listingPhotos.listingId, listingId)));

    const remainingIds = existingPhotos
      .filter((photo) => photo.id !== photoId)
      .map((photo) => photo.id);

    await applyPhotoOrder(tx, listingId, remainingIds);

    const [updatedListing] = await tx
      .update(listings)
      .set({ updatedAt: now })
      .where(eq(listings.id, listingId))
      .returning();

    if (!updatedListing) {
      return { kind: "not_found" };
    }

    const photos = await fetchOrderedPhotos(tx, listingId);
    return {
      kind: "deleted",
      deletedUrl: target.url,
      listingWithPhotos: { listing: updatedListing, photos },
    };
  });
}
