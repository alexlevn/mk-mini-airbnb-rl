"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BOOKING_STATUS_LABELS,
  fetchGuestTrips,
  formatUtcDateTime,
} from "@/lib/api/bookings";
import { isAbortError } from "@/lib/api/health";
import {
  CANCELLATION_POLICY_LABELS,
  PROPERTY_TYPE_LABELS,
  resolveListingPhotoSrc,
} from "@/lib/api/listings";
import { formatIsoDate, formatUsdCents } from "@/lib/format";
import type { BookingStatus, GuestBookingSummary } from "@/types/api";

interface TripsListWorkspaceProps {
  apiBaseUrl: string;
  initialTrips: GuestBookingSummary[];
  initialError: string | null;
}

interface TripsOverride {
  baseTrips: GuestBookingSummary[];
  baseError: string | null;
  trips: GuestBookingSummary[];
  error: string | null;
}

const STATUS_BADGE_CLASSES: Readonly<Record<BookingStatus, string>> = {
  pending: "border-warning-border bg-warning-surface text-warning",
  confirmed: "border-success-border bg-success-surface text-success",
  declined: "border-danger-border bg-danger-surface text-danger",
  cancelled_by_guest: "border-danger-border bg-danger-surface text-danger",
  cancelled_by_host: "border-danger-border bg-danger-surface text-danger",
  expired: "border-border bg-surface-subtle text-ink-muted",
  completed: "border-border bg-surface-subtle text-ink",
};

const TRIPS_LOAD_ERROR_MESSAGE =
  "Unable to load your trips from the local Mini-airbnb API. Check that the server is running and try again.";

function safeFormatIsoDate(isoDate: string): string {
  try {
    return formatIsoDate(isoDate);
  } catch {
    return isoDate;
  }
}

function safeFormatUtcDateTime(isoTimestamp: string): string {
  try {
    return formatUtcDateTime(isoTimestamp);
  } catch {
    return isoTimestamp;
  }
}

function formatPlural(count: number, singular: string, plural: string): string {
  return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
}

export function TripsListWorkspace({
  apiBaseUrl,
  initialTrips,
  initialError,
}: TripsListWorkspaceProps) {
  const router = useRouter();
  const [override, setOverride] = useState<TripsOverride | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [failedImageUrls, setFailedImageUrls] = useState<
    Readonly<Record<string, true>>
  >({});

  // Ref lock prevents same-render double clicks; sequence number drops superseded responses.
  const refreshLockRef = useRef(false);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const refreshSeqRef = useRef(0);

  const hasMatchingOverride =
    override !== null &&
    override.baseTrips === initialTrips &&
    override.baseError === initialError;
  const trips = hasMatchingOverride ? override.trips : initialTrips;
  const loadError = hasMatchingOverride ? override.error : initialError;

  useEffect(() => {
    return () => {
      refreshAbortRef.current?.abort();
    };
  }, []);

  async function handleRefresh() {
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
      const result = await fetchGuestTrips({
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (seq !== refreshSeqRef.current) {
        return;
      }

      if (result.ok) {
        setOverride({
          baseTrips: initialTrips,
          baseError: initialError,
          trips: result.data.trips,
          error: null,
        });
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      setOverride({
        baseTrips: initialTrips,
        baseError: initialError,
        trips,
        error: result.message,
      });
    } catch (error) {
      if (isAbortError(error, controller.signal) || seq !== refreshSeqRef.current) {
        return;
      }

      setOverride({
        baseTrips: initialTrips,
        baseError: initialError,
        trips,
        error: TRIPS_LOAD_ERROR_MESSAGE,
      });
    } finally {
      if (seq === refreshSeqRef.current) {
        refreshLockRef.current = false;
        setIsRefreshing(false);
      }
    }
  }

  return (
    <section aria-label="Your trips" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium text-ink-muted">
          {trips.length > 0
            ? formatPlural(trips.length, "trip", "trips")
            : "Your reservations and booking requests"}
        </p>
        <button
          type="button"
          onClick={() => {
            void handleRefresh();
          }}
          disabled={isRefreshing}
          className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isRefreshing ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger-border bg-danger-surface p-4 text-sm text-danger sm:p-5"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">Unable to load trips</p>
            <p className="leading-relaxed">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              void handleRefresh();
            }}
            disabled={isRefreshing}
            className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isRefreshing ? "Retrying..." : "Retry"}
          </button>
        </div>
      ) : null}

      {!loadError && trips.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-ink">No trips yet</h2>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
            When you send a booking request for a stay, your pending requests
            and confirmed trips will appear here.
          </p>
          <div className="mt-5">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Explore stays
            </Link>
          </div>
        </div>
      ) : null}

      {trips.length > 0 ? (
        <ul className="space-y-4">
          {trips.map((trip) => {
            const coverSrc = resolveListingPhotoSrc(
              trip.listing.cover_photo_url,
              apiBaseUrl,
            );
            const showCover = coverSrc !== null && !failedImageUrls[coverSrc];
            const statusLabel = BOOKING_STATUS_LABELS[trip.status];
            const statusBadgeClass = STATUS_BADGE_CLASSES[trip.status];

            return (
              <li key={trip.id}>
                <article
                  aria-label={trip.listing.title}
                  className="overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-2xs"
                >
                  <div className="flex flex-col sm:flex-row">
                    <div className="relative aspect-[16/10] w-full shrink-0 bg-surface-subtle sm:aspect-auto sm:w-52">
                      {showCover ? (
                        <Image
                          src={coverSrc}
                          alt={trip.listing.title}
                          fill
                          unoptimized
                          sizes="(max-width: 639px) 100vw, 208px"
                          className="object-cover"
                          onError={() => {
                            setFailedImageUrls((prev) =>
                              prev[coverSrc]
                                ? prev
                                : { ...prev, [coverSrc]: true },
                            );
                          }}
                        />
                      ) : (
                        <div className="flex h-full min-h-36 items-center justify-center px-4 text-center text-xs font-medium text-ink-muted">
                          No listing photo
                        </div>
                      )}
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                              {PROPERTY_TYPE_LABELS[trip.listing.property_type]}
                            </p>
                            <h2 className="break-words text-base font-semibold text-ink sm:text-lg">
                              {trip.listing.title}
                            </h2>
                            <p className="break-words text-sm text-ink-muted">
                              {trip.listing.neighborhood}, {trip.listing.city}
                            </p>
                          </div>

                          <span
                            className={`inline-flex shrink-0 items-center rounded-full border px-3 py-1 text-xs font-semibold ${statusBadgeClass}`}
                          >
                            {statusLabel}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink">
                          <p className="font-medium">
                            {safeFormatIsoDate(trip.check_in)} –{" "}
                            {safeFormatIsoDate(trip.check_out)}
                          </p>
                          <p className="text-ink-muted">
                            {formatPlural(trip.nights, "night", "nights")} ·{" "}
                            {formatPlural(trip.guests_count, "guest", "guests")}
                          </p>
                        </div>

                        {trip.status === "pending" ? (
                          <p className="text-xs font-medium text-warning">
                            Expires {safeFormatUtcDateTime(trip.expires_at)}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-base font-bold text-ink">
                            {formatUsdCents(trip.total_price_cents)}{" "}
                            <span className="text-xs font-normal text-ink-muted">
                              total
                            </span>
                          </p>
                          <p className="text-xs text-ink-muted">
                            {
                              CANCELLATION_POLICY_LABELS[
                                trip.cancellation_policy_snapshot
                              ]
                            }{" "}
                            cancellation
                          </p>
                        </div>

                        <Link
                          href={`/trips/${trip.id}`}
                          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                          View trip
                        </Link>
                      </div>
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
