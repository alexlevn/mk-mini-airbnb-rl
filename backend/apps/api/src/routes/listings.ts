import { Hono, type Context } from "hono";
import {
  MAX_AVATAR_BYTES,
  MAX_LISTING_PHOTOS,
  calculateStayQuote,
  createHostListingSchema,
  deleteLocalUploadBestEffort,
  getCurrentUtcMonth,
  listingIdParamSchema,
  listingQuoteQuerySchema,
  photoIdParamSchema,
  publicListingDetailQuerySchema,
  publicListingSearchQuerySchema,
  reorderListingPhotosSchema,
  saveLocalUpload,
  updateHostListingSchema,
  updateListingStatusSchema,
  type CancellationPolicy,
  type ListingAmenity,
  type ListingStatus,
  type PropertyType,
  type QuoteReasonCode,
  type StayQuoteResult,
} from "@mini-airbnb/core";
import {
  addListingPhoto,
  createListing,
  deleteListingPhoto,
  findListingWithPhotosById,
  findListingsByHostId,
  findPublishedListingDetailById,
  findPublishedListingQuoteContext,
  getFavoriteListingIdsForUser,
  hasConfirmedOrCompletedBookingForListing,
  listReviewsByListingId,
  reorderListingPhotos,
  searchPublishedListingsWithPhotos,
  setListingCoverPhoto,
  updateListingFields,
  updateListingStatus,
  type AddListingPhotoResult,
  type ConfirmedDatesProvider,
  type DbInstance,
  type ListingPhotoRow,
  type ListingWithPhotos,
  type PublicListingDetailRecord,
  type PublicListingHostSummary,
  type UpdateListingFieldsPatch,
} from "@mini-airbnb/db";
import { readBoundedMultipartFile } from "../lib/multipart.js";
import { parseBody, type ParseBodyResult } from "../lib/parse-body.js";
import { requireUser, type AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";
import { assertResourceOwner } from "../middleware/ownership-guard.js";
import { toReviewItemDto, type ReviewItemDto } from "./reviews.js";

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
  readonly is_favorited: boolean;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface PublicListingHostDto {
  readonly id: string;
  readonly full_name: string;
  readonly avatar_url: string | null;
}

export interface PublicListingDetailDto extends PublicListingSummaryDto {
  readonly host: PublicListingHostDto;
  readonly full_address?: string;
  readonly check_in_instructions?: string | null;
}

export interface PublicListingCalendarMonthDto {
  readonly month: string;
  readonly unavailable_dates: string[];
}

export interface PublicListingDetailResponseDto {
  readonly listing: PublicListingDetailDto;
  readonly calendar: PublicListingCalendarMonthDto;
  readonly reviews: ReviewItemDto[];
}

export interface QuoteValidationReasonDto {
  readonly code: QuoteReasonCode;
  readonly message: string;
}

export interface ListingQuoteDto {
  readonly listing_id: string;
  readonly check_in: string;
  readonly check_out: string;
  readonly guests: number;
  readonly nights: number;
  readonly nightly_price_cents: number;
  readonly subtotal_cents: number;
  readonly cleaning_fee_cents: number;
  readonly total_price_cents: number;
  readonly available: boolean;
  readonly unavailable_dates: string[];
  readonly reasons: QuoteValidationReasonDto[];
}

export interface ListingQuoteResponseDto {
  readonly quote: ListingQuoteDto;
}

export interface HostListingRouteDeps {
  readonly db: DbInstance;
  readonly uploadsDir: string;
  readonly now?: () => Date;
}

export interface PublicListingRouteDeps {
  readonly db: DbInstance;
  readonly confirmedDatesProvider?: ConfirmedDatesProvider;
  readonly now?: () => Date;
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
export function toPublicListingSummaryDto(
  { listing, photos }: ListingWithPhotos,
  isFavorited = false,
): PublicListingSummaryDto {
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
    is_favorited: isFavorited,
    created_at: listing.createdAt.toISOString(),
    updated_at: listing.updatedAt.toISOString(),
  };
}

// Explicitly project public host fields so email and phone never leak on public listing detail.
export function toPublicListingHostDto(host: PublicListingHostSummary): PublicListingHostDto {
  return {
    id: host.id,
    full_name: host.fullName,
    avatar_url: host.avatarUrl,
  };
}

export function toPublicListingDetailDto(
  detail: PublicListingDetailRecord,
  includePrivateAccess = false,
  isFavorited = false,
): PublicListingDetailDto {
  const base: PublicListingDetailDto = {
    ...toPublicListingSummaryDto(
      {
        listing: detail.listing,
        photos: detail.photos,
      },
      isFavorited,
    ),
    host: toPublicListingHostDto(detail.host),
  };

  // Only include private address and check-in instructions for the host or guests with a confirmed/completed booking.
  if (includePrivateAccess) {
    return {
      ...base,
      full_address: detail.listing.fullAddress,
      check_in_instructions: detail.listing.checkInInstructions,
    };
  }

  return base;
}

export function toListingQuoteDto(quote: StayQuoteResult): ListingQuoteDto {
  return {
    listing_id: quote.listingId,
    check_in: quote.checkIn,
    check_out: quote.checkOut,
    guests: quote.guests,
    nights: quote.nights,
    nightly_price_cents: quote.nightlyPriceCents,
    subtotal_cents: quote.subtotalCents,
    cleaning_fee_cents: quote.cleaningFeeCents,
    total_price_cents: quote.totalPriceCents,
    available: quote.available,
    unavailable_dates: [...quote.unavailableDates],
    reasons: quote.reasons.map((reason) => ({
      code: reason.code,
      message: reason.message,
    })),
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
  const getNow = deps.now ?? (() => new Date());

  router.use("*", async (c, next) => {
    // Set before and after next() so error responses built by app.onError also carry no-store.
    c.header("Cache-Control", "no-store");
    await next();
    c.header("Cache-Control", "no-store");
  });

  router.get("/", async (c) => {
    const query = c.req.query();
    const amenities = c.req.queries("amenities");
    const parsed = publicListingSearchQuerySchema.safeParse({
      q: query.q,
      check_in: query.check_in,
      check_out: query.check_out,
      guests: query.guests,
      min_price_cents: query.min_price_cents,
      max_price_cents: query.max_price_cents,
      property_type: query.property_type,
      amenities,
      sort: query.sort,
    });
    if (!parsed.success) {
      return jsonError(c, 400, "VALIDATION_ERROR", "Invalid listing search query parameters.", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const rows = await searchPublishedListingsWithPhotos(
      deps.db,
      {
        q: parsed.data.q,
        checkIn: parsed.data.check_in,
        checkOut: parsed.data.check_out,
        guests: parsed.data.guests,
        minPriceCents: parsed.data.min_price_cents,
        maxPriceCents: parsed.data.max_price_cents,
        propertyType: parsed.data.property_type,
        amenities: parsed.data.amenities,
        sort: parsed.data.sort,
      },
      deps.confirmedDatesProvider,
    );
    const authUser = c.get("authUser");
    const favoriteIds =
      authUser !== null && rows.length > 0
        ? await getFavoriteListingIdsForUser(
            deps.db,
            authUser.id,
            rows.map((row) => row.listing.id),
          )
        : new Set<string>();
    return c.json(
      {
        listings: rows.map((row) =>
          toPublicListingSummaryDto(row, favoriteIds.has(row.listing.id)),
        ),
      },
      200,
    );
  });

  router.get("/:listingId/quote", async (c) => {
    const listingId = parseListingIdParam(c);
    if (!listingId.ok) {
      return listingId.response;
    }

    const query = c.req.query();
    const parsed = listingQuoteQuerySchema.safeParse({
      check_in: query.check_in,
      check_out: query.check_out,
      guests: query.guests,
    });
    if (!parsed.success) {
      return jsonError(c, 400, "VALIDATION_ERROR", "Invalid stay quote query parameters.", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const context = await findPublishedListingQuoteContext(
      deps.db,
      listingId.id,
      parsed.data.check_in,
      parsed.data.check_out,
      deps.confirmedDatesProvider,
    );
    if (!context) {
      return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
    }

    const quote = calculateStayQuote({
      listingId: context.listing.id,
      checkIn: parsed.data.check_in,
      checkOut: parsed.data.check_out,
      guests: parsed.data.guests,
      nightlyPriceCents: context.listing.nightlyPriceCents,
      cleaningFeeCents: context.listing.cleaningFeeCents,
      minNights: context.listing.minNights,
      maxGuests: context.listing.maxGuests,
      unavailableDates: context.unavailableDates,
    });

    const response: ListingQuoteResponseDto = {
      quote: toListingQuoteDto(quote),
    };
    return c.json(response, 200);
  });

  router.get("/:listingId", async (c) => {
    const listingId = parseListingIdParam(c);
    if (!listingId.ok) {
      return listingId.response;
    }

    const parsed = publicListingDetailQuerySchema.safeParse({
      month: c.req.query("month"),
    });
    if (!parsed.success) {
      return jsonError(c, 400, "VALIDATION_ERROR", "Invalid calendar month query parameter.", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const month = parsed.data.month ?? getCurrentUtcMonth(getNow());
    const detail = await findPublishedListingDetailById(
      deps.db,
      listingId.id,
      month,
      deps.confirmedDatesProvider,
    );
    if (!detail) {
      return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
    }

    const authUser = c.get("authUser");
    const includePrivateAccess =
      authUser !== null &&
      (authUser.id === detail.listing.hostId ||
        (await hasConfirmedOrCompletedBookingForListing(deps.db, detail.listing.id, authUser.id)));
    const favoriteIds =
      authUser !== null
        ? await getFavoriteListingIdsForUser(deps.db, authUser.id, [detail.listing.id])
        : new Set<string>();
    const reviewRecords = await listReviewsByListingId(deps.db, detail.listing.id);

    const response: PublicListingDetailResponseDto = {
      listing: toPublicListingDetailDto(
        detail,
        includePrivateAccess,
        favoriteIds.has(detail.listing.id),
      ),
      calendar: {
        month: detail.month,
        unavailable_dates: [...detail.unavailableDates],
      },
      reviews: reviewRecords.map(toReviewItemDto),
    };
    return c.json(response, 200);
  });

  return router;
}
