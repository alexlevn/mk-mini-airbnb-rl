import { Hono, type Context } from "hono";
import { listingIdParamSchema } from "@mini-airbnb/core";
import {
  addFavorite,
  listUserFavorites,
  removeFavorite,
  type DbInstance,
  type FavoriteListingRecord,
} from "@mini-airbnb/db";
import { requireUser, type AppEnv } from "../middleware/auth-guard.js";
import { jsonError } from "../middleware/error-handler.js";
import { toPublicListingSummaryDto, type PublicListingSummaryDto } from "./listings.js";

export interface FavoriteItemDto {
  readonly listing: PublicListingSummaryDto;
  readonly favorited_at: string;
}

export interface FavoritesListResponseDto {
  readonly favorites: FavoriteItemDto[];
}

export interface AddFavoriteResponseDto {
  readonly favorite: FavoriteItemDto;
  readonly is_favorited: true;
}

export interface RemoveFavoriteResponseDto {
  readonly listing_id: string;
  readonly is_favorited: false;
}

export interface FavoriteRouteDeps {
  readonly db: DbInstance;
  readonly now?: () => Date;
}

export function toFavoriteItemDto(record: FavoriteListingRecord): FavoriteItemDto {
  return {
    listing: toPublicListingSummaryDto(record.listingWithPhotos, true),
    favorited_at: record.favoritedAt.toISOString(),
  };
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

export function favoriteRoutes(deps: FavoriteRouteDeps): Hono<AppEnv> {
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

    const rows = await listUserFavorites(deps.db, authUser.id);
    const response: FavoritesListResponseDto = {
      favorites: rows.map(toFavoriteItemDto),
    };
    return c.json(response, 200);
  });

  router.put("/:listingId", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const listingId = parseListingIdParam(c);
    if (!listingId.ok) {
      return listingId.response;
    }

    const result = await addFavorite(deps.db, {
      userId: authUser.id,
      listingId: listingId.id,
      now: getNow(),
    });

    if (result.kind === "not_found") {
      return jsonError(c, 404, "NOT_FOUND", "Listing not found.", {});
    }

    const response: AddFavoriteResponseDto = {
      favorite: toFavoriteItemDto(result.favorite),
      is_favorited: true,
    };
    return c.json(response, 200);
  });

  router.delete("/:listingId", requireUser, async (c) => {
    const authUser = c.get("authUser");
    if (!authUser) {
      return jsonError(c, 401, "UNAUTHORIZED", "Authentication is required.", {});
    }

    const listingId = parseListingIdParam(c);
    if (!listingId.ok) {
      return listingId.response;
    }

    await removeFavorite(deps.db, {
      userId: authUser.id,
      listingId: listingId.id,
    });

    const response: RemoveFavoriteResponseDto = {
      listing_id: listingId.id,
      is_favorited: false,
    };
    return c.json(response, 200);
  });

  return router;
}
