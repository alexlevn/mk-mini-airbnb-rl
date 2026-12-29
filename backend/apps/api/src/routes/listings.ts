import { Hono, type Context } from "hono";
import {
  MAX_AVATAR_BYTES,
  MAX_LISTING_PHOTOS,
  createHostListingSchema,
  deleteLocalUploadBestEffort,
  listingIdParamSchema,
  photoIdParamSchema,
  reorderListingPhotosSchema,
  saveLocalUpload,
  updateHostListingSchema,
  updateListingStatusSchema,
  type CancellationPolicy,
  type ListingAmenity,
  type ListingStatus,
  type PropertyType,
} from "@mini-airbnb/core";
import {
  addListingPhoto,
  createListing,
  deleteListingPhoto,
  findListingWithPhotosById,
  findListingsByHostId,
  findPublishedListingsWithPhotos,
  reorderListingPhotos,
  setListingCoverPhoto,
  updateListingFields,
  updateListingStatus,
  type AddListingPhotoResult,
  type DbInstance,
  type ListingPhotoRow,
  type ListingWithPhotos,
  type UpdateListingFieldsPatch,
} from "@mini-airbnb/db";
import { readBoundedMultipartFile } from "../lib/multipart.js";
import { parseBody, type ParseBodyResult } from "../lib/parse-body.js";
import { requireUser, type AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";
import { assertResourceOwner } from "../middleware/ownership-guard.js";

export interface ListingPhotoDto {
  readonly id: string;
  readonly listing_id: string;
  readonly url: string;
  readonly sort_order: number;
  readonly created_at: string;
}

export interface HostListingDto {
  readonly id: string;
  readonly host_id: string;
  readonly title: string;
  readonly description: string;
  readonly property_type: PropertyType;
  readonly city: string;
  readonly neighborhood: string;
  readonly full_address: string;
  readonly check_in_instructions: string | null;
  readonly house_rules: string | null;
  readonly max_guests: number;
  readonly bedrooms: number;
  readonly beds: number;
  readonly bathrooms: number;
  readonly amenities: ListingAmenity[];
  readonly nightly_price_cents: number;
  readonly cleaning_fee_cents: number;
  readonly min_nights: number;
  readonly cancellation_policy: CancellationPolicy;
  readonly status: ListingStatus;
  readonly avg_rating: number | null;
  readonly review_count: number;
  readonly photos: ListingPhotoDto[];
  readonly created_at: string;
  readonly updated_at: string;
}

export interface PublicListingSummaryDto {
  readonly id: string;
  readonly host_id: string;
  readonly title: string;
  readonly description: string;
  readonly property_type: PropertyType;
  readonly city: string;
  readonly neighborhood: string;
  readonly house_rules: string | null;
  readonly max_guests: number;
  readonly bedrooms: number;
  readonly beds: number;
  readonly bathrooms: number;
  readonly amenities: ListingAmenity[];
  readonly nightly_price_cents: number;
  readonly cleaning_fee_cents: number;
  readonly min_nights: number;
  readonly cancellation_policy: CancellationPolicy;
  readonly status: ListingStatus;
  readonly avg_rating: number | null;
  readonly review_count: number;
  readonly photos: ListingPhotoDto[];
  readonly created_at: string;
  readonly updated_at: string;
}

export interface HostListingRouteDeps {
  readonly db: DbInstance;
  readonly uploadsDir: string;
  readonly now?: () => Date;
}

export interface PublicListingRouteDeps {
  readonly db: DbInstance;
}

export function toListingPhotoDto(row: ListingPhotoRow): ListingPhotoDto {
  return {
    id: row.id,
    listing_id: row.listingId,
    url: row.url,
    sort_order: row.sortOrder,
    created_at: row.createdAt.toISOString(),
  };
}

export function toHostListingDto({ listing, photos }: ListingWithPhotos): HostListingDto {
  return {
    id: listing.id,
    host_id: listing.hostId,
    title: listing.title,
    description: listing.description,
    property_type: listing.propertyType,
    city: listing.city,
    neighborhood: listing.neighborhood,
    full_address: listing.fullAddress,
    check_in_instructions: listing.checkInInstructions,
    house_rules: listing.houseRules,
    max_guests: listing.maxGuests,
    bedrooms: listing.bedrooms,
    beds: listing.beds,
    bathrooms: Number(listing.bathrooms),
    amenities: [...listing.amenities],
    nightly_price_cents: listing.nightlyPriceCents,
    cleaning_fee_cents: listing.cleaningFeeCents,
    min_nights: listing.minNights,
    cancellation_policy: listing.cancellationPolicy,
    status: listing.status,
    avg_rating: listing.avgRating === null ? null : Number(listing.avgRating),
    review_count: listing.reviewCount,
    photos: photos.map(toListingPhotoDto),
    created_at: listing.createdAt.toISOString(),
    updated_at: listing.updatedAt.toISOString(),
  };
}

// Explicitly project public fields so private full_address and check_in_instructions never leak.
export function toPublicListingSummaryDto({
  listing,
  photos,
}: ListingWithPhotos): PublicListingSummaryDto {
  return {
    id: listing.id,
    host_id: listing.hostId,
    title: listing.title,
    description: listing.description,
    property_type: listing.propertyType,
    city: listing.city,
    neighborhood: listing.neighborhood,
    house_rules: listing.houseRules,
    max_guests: listing.maxGuests,
    bedrooms: listing.bedrooms,
    beds: listing.beds,
    bathrooms: Number(listing.bathrooms),
    amenities: [...listing.amenities],
    nightly_price_cents: listing.nightlyPriceCents,
    cleaning_fee_cents: listing.cleaningFeeCents,
    min_nights: listing.minNights,
    cancellation_policy: listing.cancellationPolicy,
    status: listing.status,
    avg_rating: listing.avgRating === null ? null : Number(listing.avgRating),
    review_count: listing.reviewCount,
    photos: photos.map(toListingPhotoDto),
    created_at: listing.createdAt.toISOString(),
    updated_at: listing.updatedAt.toISOString(),
  };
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

function parseListingIdParam(
  c: Context<AppEnv>,
): { readonly ok: true; readonly id: string } | { readonly ok: false; readonly response: Response } {
  const parsed = listingIdParamSchema.safeParse(c.req.param("listingId"));
  if (!parsed.success) {
    return {
      ok: false,
      response: jsonError(c, 400, "VALIDATION_ERROR", "Invalid listing identifier.", {
        issues: parsed.error.issues.map((issue) => ({
          path: "listingId",
          message: issue.message,
        })),
      }),
    };
  }
  return { ok: true, id: parsed.data };
}

function parsePhotoIdParam(
  c: Context<AppEnv>,
): { readonly ok: true; readonly id: string } | { readonly ok: false; readonly response: Response } {
  const parsed = photoIdParamSchema.safeParse(c.req.param("photoId"));
  if (!parsed.success) {
    return {
      ok: false,
      response: jsonError(c, 400, "VALIDATION_ERROR", "Invalid photo identifier.", {
        issues: parsed.error.issues.map((issue) => ({
          path: "photoId",
          message: issue.message,
        })),
      }),
    };
  }
  return { ok: true, id: parsed.data };
}

export function hostListingRoutes(deps: HostListingRouteDeps): Hono<AppEnv> {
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

    const rows = await findListingsByHostId(deps.db, authUser.id);
    return c.json({ listings: rows.map(toHostListingDto) }, 200);
  });

  router.post("/", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const parsed = await parseBody(c.req.raw, createHostListingSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    // Status is always forced to "draft" in createListing; client-supplied status is ignored.
    const created = await createListing(
      deps.db,
      {
        hostId: authUser.id,
        title: parsed.data.title,
        description: parsed.data.description ?? "",
        propertyType: parsed.data.property_type,
        city: parsed.data.city,
        neighborhood: parsed.data.neighborhood,
        fullAddress: parsed.data.full_address ?? "",
        checkInInstructions: parsed.data.check_in_instructions ?? null,
        houseRules: parsed.data.house_rules ?? null,
        maxGuests: parsed.data.max_guests,
        bedrooms: parsed.data.bedrooms,
        beds: parsed.data.beds,
        bathrooms: parsed.data.bathrooms,
        amenities: parsed.data.amenities ?? [],
        nightlyPriceCents: parsed.data.nightly_price_cents,
        cleaningFeeCents: parsed.data.cleaning_fee_cents ?? 0,
        minNights: parsed.data.min_nights ?? 1,
        cancellationPolicy: parsed.data.cancellation_policy ?? "flexible",
      },
      getNow(),
    );

    return c.json({ listing: toHostListingDto(created) }, 201);
  });

  router.get("/:listingId", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const listingId = parseListingIdParam(c);
    if (!listingId.ok) {
      return listingId.response;
    }

    const existing = await findListingWithPhotosById(deps.db, listingId.id);
    if (!existing) {
      return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
    }

    assertResourceOwner(authUser, existing.listing.hostId);
    return c.json({ listing: toHostListingDto(existing) }, 200);
  });

  router.patch("/:listingId", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const listingId = parseListingIdParam(c);
    if (!listingId.ok) {
      return listingId.response;
    }

    const existing = await findListingWithPhotosById(deps.db, listingId.id);
    if (!existing) {
      return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
    }

    // Check ownership before parsing body so unauthorized callers always receive 403.
    assertResourceOwner(authUser, existing.listing.hostId);

    const parsed = await parseBody(c.req.raw, updateHostListingSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const patch: UpdateListingFieldsPatch = {
      title: parsed.data.title,
      description: parsed.data.description,
      propertyType: parsed.data.property_type,
      city: parsed.data.city,
      neighborhood: parsed.data.neighborhood,
      fullAddress: parsed.data.full_address,
      checkInInstructions: parsed.data.check_in_instructions,
      houseRules: parsed.data.house_rules,
      maxGuests: parsed.data.max_guests,
      bedrooms: parsed.data.bedrooms,
      beds: parsed.data.beds,
      bathrooms: parsed.data.bathrooms,
      amenities: parsed.data.amenities,
      nightlyPriceCents: parsed.data.nightly_price_cents,
      cleaningFeeCents: parsed.data.cleaning_fee_cents,
      minNights: parsed.data.min_nights,
      cancellationPolicy: parsed.data.cancellation_policy,
    };

    const result = await updateListingFields(deps.db, listingId.id, patch, getNow());
    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
      case "publish_requirements_not_met":
        return jsonError(
          c,
          400,
          "PUBLISH_REQUIREMENTS_NOT_MET",
          "Published listing must continue to meet all publishing requirements.",
          {
            missing_fields: result.missingFields,
            issues: result.issues,
          },
        );
      case "updated":
        return c.json({ listing: toHostListingDto(result.listingWithPhotos) }, 200);
    }
  });

  router.patch("/:listingId/status", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const listingId = parseListingIdParam(c);
    if (!listingId.ok) {
      return listingId.response;
    }

    const existing = await findListingWithPhotosById(deps.db, listingId.id);
    if (!existing) {
      return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
    }

    // Check ownership before parsing body so unauthorized callers always receive 403.
    assertResourceOwner(authUser, existing.listing.hostId);

    const parsed = await parseBody(c.req.raw, updateListingStatusSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const result = await updateListingStatus(deps.db, listingId.id, parsed.data.status, getNow());
    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
      case "suspended":
        return jsonError(
          c,
          403,
          "FORBIDDEN",
          "Suspended listings cannot be modified by the host.",
          {},
        );
      case "publish_requirements_not_met":
        return jsonError(
          c,
          400,
          "PUBLISH_REQUIREMENTS_NOT_MET",
          "Listing does not meet publishing requirements.",
          {
            missing_fields: result.missingFields,
            issues: result.issues,
          },
        );
      case "updated":
        return c.json({ listing: toHostListingDto(result.listingWithPhotos) }, 200);
    }
  });

  router.post("/:listingId/photos", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const listingId = parseListingIdParam(c);
    if (!listingId.ok) {
      return listingId.response;
    }

    const existing = await findListingWithPhotosById(deps.db, listingId.id);
    if (!existing) {
      return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
    }

    assertResourceOwner(authUser, existing.listing.hostId);

    // Reject before reading the upload body or touching disk when the listing is already at cap.
    if (existing.photos.length >= MAX_LISTING_PHOTOS) {
      return jsonError(
        c,
        400,
        "PHOTO_LIMIT_EXCEEDED",
        `A listing can have at most ${MAX_LISTING_PHOTOS} photos.`,
        { maxPhotos: MAX_LISTING_PHOTOS },
      );
    }

    const fileResult = await readBoundedMultipartFile(c.req.raw, "photo", MAX_AVATAR_BYTES);
    if (!fileResult.ok) {
      return jsonError(c, 400, fileResult.code, fileResult.message, fileResult.details);
    }

    const saved = await saveLocalUpload(deps.uploadsDir, "listings", fileResult.bytes);

    let result: AddListingPhotoResult;
    try {
      result = await addListingPhoto(deps.db, listingId.id, saved.relativePath, getNow());
    } catch (err) {
      // Remove the newly written file if DB persistence fails so disk never collects orphans.
      await deleteLocalUploadBestEffort(deps.uploadsDir, saved.relativePath);
      throw err;
    }

    switch (result.kind) {
      case "not_found":
        await deleteLocalUploadBestEffort(deps.uploadsDir, saved.relativePath);
        return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
      case "limit_exceeded":
        await deleteLocalUploadBestEffort(deps.uploadsDir, saved.relativePath);
        return jsonError(
          c,
          400,
          "PHOTO_LIMIT_EXCEEDED",
          `A listing can have at most ${MAX_LISTING_PHOTOS} photos.`,
          { maxPhotos: MAX_LISTING_PHOTOS },
        );
      case "created":
        return c.json(
          {
            listing: toHostListingDto(result.listingWithPhotos),
            photo: toListingPhotoDto(result.photo),
          },
          201,
        );
    }
  });

  router.put("/:listingId/photos/order", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const listingId = parseListingIdParam(c);
    if (!listingId.ok) {
      return listingId.response;
    }

    const existing = await findListingWithPhotosById(deps.db, listingId.id);
    if (!existing) {
      return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
    }

    // Check ownership before parsing body so unauthorized callers always receive 403.
    assertResourceOwner(authUser, existing.listing.hostId);

    const parsed = await parseBody(c.req.raw, reorderListingPhotosSchema);
    if (!parsed.ok) {
      return mapParseBodyError(c, parsed);
    }

    const result = await reorderListingPhotos(
      deps.db,
      listingId.id,
      parsed.data.photo_ids,
      getNow(),
    );
    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
      case "invalid_photo_set":
        return jsonError(
          c,
          400,
          "VALIDATION_ERROR",
          "photo_ids must match the listing's existing photos exactly.",
          {
            issues: [
              {
                path: "photo_ids",
                message: "photo_ids must include every existing photo of the listing exactly once.",
              },
            ],
          },
        );
      case "updated":
        return c.json({ listing: toHostListingDto(result.listingWithPhotos) }, 200);
    }
  });

  router.patch("/:listingId/photos/:photoId/cover", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const listingId = parseListingIdParam(c);
    if (!listingId.ok) {
      return listingId.response;
    }

    const existing = await findListingWithPhotosById(deps.db, listingId.id);
    if (!existing) {
      return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
    }

    // Check ownership before validating photoId so unauthorized callers always receive 403.
    assertResourceOwner(authUser, existing.listing.hostId);

    const photoId = parsePhotoIdParam(c);
    if (!photoId.ok) {
      return photoId.response;
    }

    const result = await setListingCoverPhoto(deps.db, listingId.id, photoId.id, getNow());
    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
      case "photo_not_found":
        return jsonError(c, 404, "NOT_FOUND", "Listing photo not found.", {});
      case "updated":
        return c.json({ listing: toHostListingDto(result.listingWithPhotos) }, 200);
    }
  });

  router.delete("/:listingId/photos/:photoId", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const listingId = parseListingIdParam(c);
    if (!listingId.ok) {
      return listingId.response;
    }

    const existing = await findListingWithPhotosById(deps.db, listingId.id);
    if (!existing) {
      return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
    }

    // Check ownership before validating photoId so unauthorized callers always receive 403.
    assertResourceOwner(authUser, existing.listing.hostId);

    const photoId = parsePhotoIdParam(c);
    if (!photoId.ok) {
      return photoId.response;
    }

    const result = await deleteListingPhoto(deps.db, listingId.id, photoId.id, getNow());
    switch (result.kind) {
      case "not_found":
        return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
      case "photo_not_found":
        return jsonError(c, 404, "NOT_FOUND", "Listing photo not found.", {});
      case "last_photo_published":
        return jsonError(
          c,
          400,
          "CANNOT_DELETE_LAST_PHOTO",
          "A published listing must keep at least one photo.",
          {},
        );
      case "deleted":
        // Delete disk file only after DB commit succeeds so failed transactions never lose media.
        await deleteLocalUploadBestEffort(deps.uploadsDir, result.deletedUrl);
        return c.json({ listing: toHostListingDto(result.listingWithPhotos) }, 200);
    }
  });

  return router;
}

export function publicListingRoutes(deps: PublicListingRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.use("*", async (c, next) => {
    // Set before and after next() so error responses built by app.onError also carry no-store.
    c.header("Cache-Control", "no-store");
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.get("/", async (c) => {
    const rows = await findPublishedListingsWithPhotos(deps.db);
    return c.json({ listings: rows.map(toPublicListingSummaryDto) }, 200);
  });

  return router;
}
