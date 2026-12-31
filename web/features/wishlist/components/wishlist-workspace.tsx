"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FavoriteToggleButton } from "@/features/wishlist/components/favorite-toggle-button";
import {
  FAVORITES_UPDATED_EVENT,
  fetchFavorites,
  type FavoritesUpdatedEventDetail,
} from "@/lib/api/favorites";
import { isAbortError } from "@/lib/api/health";
import {
  PROPERTY_TYPE_LABELS,
  resolveListingPhotoSrc,
} from "@/lib/api/listings";
import { formatNightlyRate } from "@/lib/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { FavoriteItem } from "@/types/api";

export interface WishlistWorkspaceProps {
  apiBaseUrl: string;
  initialFavorites: FavoriteItem[];
  initialError: string | null;
}

interface WishlistOverride {
  baseFavorites: FavoriteItem[];
  baseError: string | null;
  favorites: FavoriteItem[];
  error: string | null;
}

const WISHLIST_LOAD_ERROR_MESSAGE =
  "Unable to load your wishlist from the local Mini-airbnb API. Check that the server is running and try again.";

const UTC_DISPLAY_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function formatSavedDate(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return isoTimestamp;
  }

  return UTC_DISPLAY_DATE_FORMATTER.format(parsed);
}

function formatSavedCount(count: number): string {
  return count === 1 ? "1 saved stay" : `${count} saved stays`;
}

function formatRatingSummary(
  avgRating: number | null,
  reviewCount: number,
): string {
  if (avgRating === null) {
    return "New";
  }

  const rounded = avgRating.toFixed(1);
  if (reviewCount > 0) {
    return `${rounded} (${reviewCount})`;
  }
  return rounded;
}

export function WishlistWorkspace({
  apiBaseUrl,
  initialFavorites,
  initialError,
}: WishlistWorkspaceProps) {
  const router = useRouter();
  const isHydrated = useHydrated();
  const [override, setOverride] = useState<WishlistOverride | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [failedImageUrls, setFailedImageUrls] = useState<
    Readonly<Record<string, true>>
  >({});

  // Ref lock prevents same-render double clicks; sequence number drops superseded responses.
  const refreshLockRef = useRef(false);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const refreshSeqRef = useRef(0);
  const refreshButtonRef = useRef<HTMLButtonElement | null>(null);

  const hasMatchingOverride =
    override !== null &&
    override.baseFavorites === initialFavorites &&
    override.baseError === initialError;
  const favorites = hasMatchingOverride ? override.favorites : initialFavorites;
  const loadError = hasMatchingOverride ? override.error : initialError;

  useEffect(() => {
    return () => {
      refreshSeqRef.current += 1;
      refreshAbortRef.current?.abort();
      refreshAbortRef.current = null;
      refreshLockRef.current = false;
    };
  }, []);

  useEffect(() => {
    function handleFavoritesUpdated(event: Event): void {
      const customEvent = event as CustomEvent<FavoritesUpdatedEventDetail>;
      const detail = customEvent.detail;
      if (!detail || detail.isFavorited !== false) {
        return;
      }

      // Drop any older in-flight refresh so it cannot resurrect a removed favorite.
      refreshSeqRef.current += 1;
      refreshAbortRef.current?.abort();
      refreshAbortRef.current = null;
      refreshLockRef.current = false;
      setIsRefreshing(false);

      setOverride((prev) => {
        const hasPrev =
          prev !== null &&
          prev.baseFavorites === initialFavorites &&
          prev.baseError === initialError;
        const currentFavorites = hasPrev ? prev.favorites : initialFavorites;
        const currentError = hasPrev ? prev.error : initialError;
        const nextFavorites = currentFavorites.filter(
          (item) => item.listing.id !== detail.listingId,
        );
        if (nextFavorites.length === currentFavorites.length) {
          return prev;
        }

        return {
          baseFavorites: initialFavorites,
          baseError: initialError,
          favorites: nextFavorites,
          error: currentError,
        };
      });
    }

    window.addEventListener(FAVORITES_UPDATED_EVENT, handleFavoritesUpdated);
    return () => {
      window.removeEventListener(
        FAVORITES_UPDATED_EVENT,
        handleFavoritesUpdated,
      );
    };
  }, [initialError, initialFavorites]);

  async function handleRefresh(): Promise<void> {
    if (refreshLockRef.current) {
      return;
    }

    refreshLockRef.current = true;
    setIsRefreshing(true);

    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    const seq = ++refreshSeqRef.current;

    try {
      const result = await fetchFavorites({
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (seq !== refreshSeqRef.current) {
        return;
      }

      if (result.ok) {
        setOverride({
          baseFavorites: initialFavorites,
          baseError: initialError,
          favorites: result.data.favorites,
          error: null,
        });
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      setOverride({
        baseFavorites: initialFavorites,
        baseError: initialError,
        favorites,
        error: result.message,
      });
    } catch (error) {
      if (
        isAbortError(error, controller.signal) ||
        seq !== refreshSeqRef.current
      ) {
        return;
      }

      setOverride({
        baseFavorites: initialFavorites,
        baseError: initialError,
        favorites,
        error: WISHLIST_LOAD_ERROR_MESSAGE,
      });
    } finally {
      if (refreshAbortRef.current === controller) {
        refreshAbortRef.current = null;
      }
      if (seq === refreshSeqRef.current) {
        refreshLockRef.current = false;
        setIsRefreshing(false);
      }
    }
  }

  function handleUnfavorited(listingId: string): void {
    // Drop any older in-flight refresh so it cannot resurrect the removed card.
    refreshSeqRef.current += 1;
    refreshAbortRef.current?.abort();
    refreshAbortRef.current = null;
    refreshLockRef.current = false;
    setIsRefreshing(false);

    setOverride((prev) => {
      const hasPrev =
        prev !== null &&
        prev.baseFavorites === initialFavorites &&
        prev.baseError === initialError;
      const currentFavorites = hasPrev ? prev.favorites : initialFavorites;
      const currentError = hasPrev ? prev.error : initialError;

      return {
        baseFavorites: initialFavorites,
        baseError: initialError,
        favorites: currentFavorites.filter(
          (item) => item.listing.id !== listingId,
        ),
        error: currentError,
      };
    });

    // Move focus explicitly when the removed card unmounts so keyboard focus never drops to body.
    refreshButtonRef.current?.focus();
  }

  return (
    <section aria-label="Saved stays" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface-elevated p-4 sm:px-5">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">
            {formatSavedCount(favorites.length)}
          </p>
          <p className="text-xs text-ink-muted">
            Saved places stay synced across your web, iOS, and Android sessions.
          </p>
        </div>

        <button
          ref={refreshButtonRef}
          type="button"
          onClick={() => {
            void handleRefresh();
          }}
          disabled={!isHydrated || isRefreshing}
          className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRefreshing ? "cursor-not-allowed opacity-60" : ""}`}
        >
          {isRefreshing ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {loadError ? (
        <div
          role="alert"
          className="rounded-2xl border border-danger-border bg-danger-surface p-5 text-sm text-danger"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 leading-relaxed">{loadError}</p>
            <button
              type="button"
              onClick={() => {
                void handleRefresh();
              }}
              disabled={!isHydrated || isRefreshing}
              className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRefreshing ? "cursor-not-allowed opacity-60" : ""}`}
            >
              {isRefreshing ? "Retrying..." : "Retry"}
            </button>
          </div>
        </div>
      ) : null}

      {favorites.length === 0 && loadError === null ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface-elevated p-6 text-center sm:p-8">
          <h2 className="text-base font-semibold text-ink sm:text-lg">
            No saved stays yet
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-muted">
            Tap the heart button on any published stay to keep it in your
            wishlist for easy comparison later.
          </p>
          <div className="mt-5 flex justify-center">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Explore stays
            </Link>
          </div>
        </div>
      ) : favorites.length > 0 ? (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {favorites.map((item) => {
            const { listing, favorited_at: favoritedAt } = item;
            const coverPhoto =
              listing.photos.find((photo) => photo.sort_order === 0) ??
              listing.photos[0] ??
              null;
            const coverSrc = resolveListingPhotoSrc(coverPhoto?.url, apiBaseUrl);
            const showCoverImage =
              coverSrc !== null && !failedImageUrls[coverSrc];
            const detailHref = `/listings/${encodeURIComponent(listing.id)}`;

            return (
              <li key={listing.id} className="min-w-0">
                <article
                  aria-label={listing.title}
                  className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-surface-elevated transition-colors hover:border-ink-muted/40"
                >
                  <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden border-b border-border bg-surface-subtle">
                    {showCoverImage ? (
                      <Image
                        src={coverSrc}
                        alt={`${listing.title} cover photo`}
                        width={640}
                        height={480}
                        unoptimized
                        className="h-full w-full object-cover"
                        onError={() => {
                          setFailedImageUrls((prev) =>
                            prev[coverSrc]
                              ? prev
                              : { ...prev, [coverSrc]: true },
                          );
                        }}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center px-4 text-center">
                        <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                          No photo available
                        </span>
                      </div>
                    )}

                    <div className="absolute left-3 right-16 top-3 flex flex-wrap gap-1.5">
                      <span className="inline-flex items-center rounded-full border border-border bg-surface-elevated/95 px-2.5 py-0.5 text-xs font-semibold text-ink">
                        {PROPERTY_TYPE_LABELS[listing.property_type]}
                      </span>
                      {listing.min_nights > 1 ? (
                        <span className="inline-flex items-center rounded-full border border-warning-border bg-warning-surface/95 px-2.5 py-0.5 text-xs font-semibold text-warning">
                          Min {listing.min_nights} nights
                        </span>
                      ) : null}
                    </div>

                    <div className="absolute right-3 top-3 z-10">
                      <FavoriteToggleButton
                        apiBaseUrl={apiBaseUrl}
                        listingId={listing.id}
                        initialIsFavorited={true}
                        isAuthenticated={true}
                        variant="icon"
                        onToggleChange={(nextValue) => {
                          if (!nextValue) {
                            handleUnfavorited(listing.id);
                          }
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-4 p-4">
                    <div className="min-w-0 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="min-w-0 flex-1 break-words text-base font-semibold leading-snug text-ink">
                          <Link
                            href={detailHref}
                            className="rounded-sm hover:text-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          >
                            {listing.title}
                          </Link>
                        </h2>
                        <span
                          aria-label={
                            listing.avg_rating === null
                              ? "New listing"
                              : `Rated ${listing.avg_rating.toFixed(1)} out of 5`
                          }
                          className="inline-flex shrink-0 items-center rounded-full border border-border bg-surface px-2 py-0.5 text-xs font-semibold text-ink"
                        >
                          {listing.avg_rating !== null ? (
                            <span aria-hidden="true" className="mr-1 text-accent">
                              ★
                            </span>
                          ) : null}
                          {formatRatingSummary(
                            listing.avg_rating,
                            listing.review_count,
                          )}
                        </span>
                      </div>

                      <p className="break-words text-sm text-ink-muted">
                        {listing.neighborhood}, {listing.city}
                      </p>

                      <p className="text-xs text-ink-muted">
                        Saved on {formatSavedDate(favoritedAt)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                      <p className="text-sm font-bold text-ink">
                        {formatNightlyRate(listing.nightly_price_cents)}
                      </p>
                      <Link
                        href={detailHref}
                        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        View details
                      </Link>
                    </div>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
