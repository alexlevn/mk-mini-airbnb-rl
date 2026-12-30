"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { isAbortError } from "@/lib/api/health";
import {
  LISTING_STATUS_LABELS,
  PROPERTY_TYPE_LABELS,
  PUBLISH_FIELD_LABELS,
  evaluateClientPublishRequirements,
  extractMissingPublishFields,
  fetchHostListings,
  resolveListingPhotoSrc,
  updateHostListingStatus,
} from "@/lib/api/listings";
import { formatNightlyRate } from "@/lib/format";
import type {
  HostListing,
  HostMutableListingStatus,
  ListingStatus,
} from "@/types/api";

interface HostListingsDashboardProps {
  apiBaseUrl: string;
  initialListings: HostListing[];
  initialError: string | null;
}

interface DashboardOverride {
  baseListings: HostListing[];
  baseError: string | null;
  listings: HostListing[];
  error: string | null;
}

interface CardStatusError {
  message: string;
  missingFields: string[];
}

const STATUS_BADGE_CLASSES: Readonly<Record<ListingStatus, string>> = {
  draft: "border-border bg-surface-subtle text-ink-muted",
  published: "border-success-border bg-success-surface text-success",
  unlisted: "border-warning-border bg-warning-surface text-warning",
  suspended: "border-danger-border bg-danger-surface text-danger",
};

function formatPhotoCount(count: number): string {
  return count === 1 ? "1 photo" : `${count} photos`;
}

function formatListingCount(count: number): string {
  return count === 1 ? "1 listing" : `${count} listings`;
}

function formatCapacitySummary(listing: HostListing): string {
  const guests =
    listing.max_guests === 1 ? "1 guest" : `${listing.max_guests} guests`;
  const bedrooms =
    listing.bedrooms === 1 ? "1 bedroom" : `${listing.bedrooms} bedrooms`;
  const beds = listing.beds === 1 ? "1 bed" : `${listing.beds} beds`;
  const baths = listing.bathrooms === 1 ? "1 bath" : `${listing.bathrooms} baths`;
  return `${guests} · ${bedrooms} · ${beds} · ${baths}`;
}

export function HostListingsDashboard({
  apiBaseUrl,
  initialListings,
  initialError,
}: HostListingsDashboardProps) {
  const router = useRouter();
  const [override, setOverride] = useState<DashboardOverride | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [pendingStatusIds, setPendingStatusIds] = useState<
    Readonly<Record<string, boolean>>
  >({});
  const [cardErrors, setCardErrors] = useState<
    Readonly<Record<string, CardStatusError>>
  >({});
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [failedImageUrls, setFailedImageUrls] = useState<
    Readonly<Record<string, true>>
  >({});

  const retryInFlightRef = useRef(false);
  const listRefreshAbortRef = useRef<AbortController | null>(null);
  const listRefreshSeqRef = useRef(0);
  const pendingListingIdsRef = useRef<Set<string>>(new Set());
  const statusAbortControllersRef = useRef<Map<string, AbortController>>(
    new Map(),
  );

  // Derive active list from latest server props unless updated for the current prop identity.
  const hasMatchingOverride =
    override !== null &&
    override.baseListings === initialListings &&
    override.baseError === initialError;
  const listings = hasMatchingOverride ? override.listings : initialListings;
  const loadError = hasMatchingOverride ? override.error : initialError;

  useEffect(() => {
    const statusControllers = statusAbortControllersRef.current;
    return () => {
      listRefreshAbortRef.current?.abort();
      for (const controller of statusControllers.values()) {
        controller.abort();
      }
      statusControllers.clear();
    };
  }, []);

  async function handleRetry() {
    if (retryInFlightRef.current) {
      return;
    }

    retryInFlightRef.current = true;
    setIsRetrying(true);
    setStatusNotice(null);

    listRefreshAbortRef.current?.abort();
    const controller = new AbortController();
    listRefreshAbortRef.current = controller;
    const refreshSeq = ++listRefreshSeqRef.current;

    try {
      const result = await fetchHostListings({
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (refreshSeq !== listRefreshSeqRef.current) {
        return;
      }

      if (result.ok) {
        setCardErrors({});
        setOverride({
          baseListings: initialListings,
          baseError: initialError,
          listings: result.data.listings,
          error: null,
        });
        router.refresh();
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      setOverride((prev) => {
        const currentListings =
          prev &&
          prev.baseListings === initialListings &&
          prev.baseError === initialError
            ? prev.listings
            : initialListings;
        return {
          baseListings: initialListings,
          baseError: initialError,
          listings: currentListings,
          error: result.message,
        };
      });
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        refreshSeq === listRefreshSeqRef.current
      ) {
        setOverride((prev) => {
          const currentListings =
            prev &&
            prev.baseListings === initialListings &&
            prev.baseError === initialError
              ? prev.listings
              : initialListings;
          return {
            baseListings: initialListings,
            baseError: initialError,
            listings: currentListings,
            error: "Unable to reload your listings. Please try again.",
          };
        });
      }
    } finally {
      if (listRefreshAbortRef.current === controller) {
        listRefreshAbortRef.current = null;
      }
      retryInFlightRef.current = false;
      setIsRetrying(false);
    }
  }

  async function handleToggleStatus(
    listing: HostListing,
    targetStatus: HostMutableListingStatus,
  ) {
    if (pendingListingIdsRef.current.has(listing.id)) {
      return;
    }

    pendingListingIdsRef.current.add(listing.id);
    setPendingStatusIds((prev) => ({ ...prev, [listing.id]: true }));
    setStatusNotice(null);
    setCardErrors((prev) => {
      if (!prev[listing.id]) {
        return prev;
      }
      const next = { ...prev };
      delete next[listing.id];
      return next;
    });

    const controller = new AbortController();
    statusAbortControllersRef.current.set(listing.id, controller);

    try {
      const result = await updateHostListingStatus(listing.id, targetStatus, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (result.ok) {
        const updatedListing = result.data.listing;
        // Apply the server-returned listing via functional update so concurrent card toggles never clobber each other.
        setOverride((prev) => {
          const currentListings =
            prev &&
            prev.baseListings === initialListings &&
            prev.baseError === initialError
              ? prev.listings
              : initialListings;
          return {
            baseListings: initialListings,
            baseError: initialError,
            listings: currentListings.map((item) =>
              item.id === updatedListing.id ? updatedListing : item,
            ),
            error: null,
          };
        });
        setStatusNotice(
          targetStatus === "published"
            ? `Published "${updatedListing.title}".`
            : `Unlisted "${updatedListing.title}".`,
        );

        // Re-read authoritative host listings; abort superseded refreshes to prevent out-of-order overwrites.
        listRefreshAbortRef.current?.abort();
        const refreshController = new AbortController();
        listRefreshAbortRef.current = refreshController;
        const refreshSeq = ++listRefreshSeqRef.current;

        try {
          const refreshed = await fetchHostListings({
            baseUrl: apiBaseUrl,
            signal: refreshController.signal,
          });
          if (refreshed.ok && refreshSeq === listRefreshSeqRef.current) {
            setOverride({
              baseListings: initialListings,
              baseError: initialError,
              listings: refreshed.data.listings,
              error: null,
            });
          }
        } catch (refreshError) {
          if (isAbortError(refreshError, refreshController.signal)) {
            return;
          }
        } finally {
          if (listRefreshAbortRef.current === refreshController) {
            listRefreshAbortRef.current = null;
          }
        }

        router.refresh();
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      if (
        result.kind === "api" &&
        result.code === "PUBLISH_REQUIREMENTS_NOT_MET"
      ) {
        const extracted = extractMissingPublishFields(result.details);
        const missingFields =
          extracted.length > 0
            ? extracted
            : evaluateClientPublishRequirements(listing);

        setCardErrors((prev) => ({
          ...prev,
          [listing.id]: {
            message:
              result.message ||
              "Complete the required listing details before publishing.",
            missingFields,
          },
        }));
        return;
      }

      setCardErrors((prev) => ({
        ...prev,
        [listing.id]: {
          message: result.message,
          missingFields: [],
        },
      }));
    } catch (error) {
      if (!isAbortError(error, controller.signal)) {
        setCardErrors((prev) => ({
          ...prev,
          [listing.id]: {
            message: "Unable to update listing status. Please try again.",
            missingFields: [],
          },
        }));
      }
    } finally {
      if (statusAbortControllersRef.current.get(listing.id) === controller) {
        statusAbortControllersRef.current.delete(listing.id);
      }
      pendingListingIdsRef.current.delete(listing.id);
      setPendingStatusIds((prev) => {
        const next = { ...prev };
        delete next[listing.id];
        return next;
      });
    }
  }

  return (
    <section
      aria-labelledby="host-listings-heading"
      className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="host-listings-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              Your Listings
            </h2>
            {loadError === null ? (
              <span className="inline-flex items-center rounded-full border border-border bg-surface-subtle px-2.5 py-0.5 text-xs font-semibold text-ink-muted">
                {formatListingCount(listings.length)}
              </span>
            ) : null}
          </div>
          <p className="text-sm leading-relaxed text-ink-muted">
            Create stays, manage photos, and control whether each listing is
            visible to guests.
          </p>
        </div>

        <Link
          href="/host/listings/new"
          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Create listing
        </Link>
      </div>

      {statusNotice ? (
        <p
          role="status"
          aria-live="polite"
          className="mt-4 rounded-xl border border-success-border bg-success-surface px-4 py-3 text-sm font-medium text-success"
        >
          {statusNotice}
        </p>
      ) : null}

      {loadError !== null ? (
        <div
          role="alert"
          className="mt-5 rounded-xl border border-danger-border bg-danger-surface p-4 sm:p-5"
        >
          <p className="text-sm font-semibold text-danger">
            Unable to load your listings
          </p>
          <p className="mt-1 text-sm leading-relaxed text-danger">{loadError}</p>
          <div className="mt-4">
            <button
              type="button"
              onClick={handleRetry}
              disabled={isRetrying}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {isRetrying ? "Retrying..." : "Retry"}
            </button>
          </div>
        </div>
      ) : listings.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-border bg-surface p-6 text-center sm:p-8">
          <h3 className="text-base font-semibold text-ink">No listings yet</h3>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-muted">
            Start a draft with your property details, nightly pricing, and local
            photos. Publish whenever you are ready to welcome guests.
          </p>
          <div className="mt-5 flex justify-center">
            <Link
              href="/host/listings/new"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Create your first listing
            </Link>
          </div>
        </div>
      ) : (
        <ul className="mt-5 flex flex-col gap-4">
          {listings.map((listing) => {
            const coverPhoto =
              listing.photos.find((photo) => photo.sort_order === 0) ??
              listing.photos[0] ??
              null;
            const coverSrc = resolveListingPhotoSrc(coverPhoto?.url, apiBaseUrl);
            const showCoverImage =
              coverSrc !== null && !failedImageUrls[coverSrc];
            const isUpdatingStatus = Boolean(pendingStatusIds[listing.id]);
            const cardError = cardErrors[listing.id];
            const isPublished = listing.status === "published";
            const canToggleStatus = listing.status !== "suspended";
            const targetStatus: HostMutableListingStatus = isPublished
              ? "unlisted"
              : "published";

            return (
              <li key={listing.id}>
                <article
                  aria-label={listing.title}
                  className="rounded-xl border border-border bg-surface p-4 transition-colors sm:p-5"
                >
                  <div className="flex flex-col gap-4 sm:flex-row">
                    <div className="relative h-44 w-full shrink-0 overflow-hidden rounded-xl border border-border bg-surface-subtle sm:h-32 sm:w-44">
                      {showCoverImage ? (
                        <Image
                          src={coverSrc}
                          alt={`${listing.title} cover photo`}
                          width={352}
                          height={256}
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
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-3 text-center">
                          <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                            No photos
                          </span>
                          <span className="text-xs text-ink-muted">
                            Add a cover photo in the editor
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h3 className="min-w-0 break-words text-base font-semibold text-ink">
                            {listing.title}
                          </h3>
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE_CLASSES[listing.status]}`}
                          >
                            {LISTING_STATUS_LABELS[listing.status]}
                          </span>
                        </div>

                        <p className="break-words text-sm text-ink-muted">
                          {PROPERTY_TYPE_LABELS[listing.property_type]} ·{" "}
                          {listing.neighborhood}, {listing.city}
                        </p>

                        <p className="text-xs text-ink-muted">
                          {formatCapacitySummary(listing)}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-sm">
                          <span className="font-semibold text-ink">
                            {formatNightlyRate(listing.nightly_price_cents)}
                          </span>
                          <span className="text-ink-muted">
                            {formatPhotoCount(listing.photos.length)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <Link
                          href={`/host/listings/${listing.id}/edit`}
                          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                          Edit listing
                        </Link>

                        <Link
                          href={`/host/listings/${listing.id}/calendar`}
                          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                          Manage calendar
                        </Link>

                        {canToggleStatus ? (
                          <button
                            type="button"
                            disabled={isUpdatingStatus}
                            onClick={() =>
                              handleToggleStatus(listing, targetStatus)
                            }
                            className={
                              isPublished
                                ? "inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                                : "inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                            }
                          >
                            {isUpdatingStatus
                              ? "Updating..."
                              : isPublished
                                ? "Unlist"
                                : "Publish"}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {cardError ? (
                    <div
                      role="alert"
                      className={
                        cardError.missingFields.length > 0
                          ? "mt-4 rounded-xl border border-warning-border bg-warning-surface p-3.5 text-sm text-warning"
                          : "mt-4 rounded-xl border border-danger-border bg-danger-surface p-3.5 text-sm text-danger"
                      }
                    >
                      <p className="font-semibold">{cardError.message}</p>
                      {cardError.missingFields.length > 0 ? (
                        <>
                          <ul className="mt-2 list-disc space-y-1 pl-5">
                            {cardError.missingFields.map((field) => (
                              <li key={field}>
                                {PUBLISH_FIELD_LABELS[field] ?? field}
                              </li>
                            ))}
                          </ul>
                          <div className="mt-3">
                            <Link
                              href={`/host/listings/${listing.id}/edit`}
                              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-warning-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-warning transition-colors hover:bg-warning-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                            >
                              Complete listing details
                            </Link>
                          </div>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
