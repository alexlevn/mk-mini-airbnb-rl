"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { UserAvatar } from "@/components/user-avatar";
import {
  BOOKING_STATUS_LABELS,
  fetchGuestBookingDetail,
  formatUtcDateTime,
} from "@/lib/api/bookings";
import { isAbortError } from "@/lib/api/health";
import {
  CANCELLATION_POLICY_LABELS,
  PROPERTY_TYPE_LABELS,
  resolveListingPhotoSrc,
} from "@/lib/api/listings";
import { CANCELLATION_POLICY_DESCRIPTIONS } from "@/lib/api/search";
import { formatIsoDate, formatUsdCents } from "@/lib/format";
import type { BookingStatus, GuestBookingDetail } from "@/types/api";

interface TripDetailWorkspaceProps {
  apiBaseUrl: string;
  initialBooking: GuestBookingDetail;
  justCreated: boolean;
}

interface BookingOverride {
  baseBooking: GuestBookingDetail;
  booking: GuestBookingDetail;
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

const REFRESH_ERROR_MESSAGE =
  "Unable to refresh this trip from the local Mini-airbnb API. Check that the server is running and try again.";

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

export function TripDetailWorkspace({
  apiBaseUrl,
  initialBooking,
  justCreated,
}: TripDetailWorkspaceProps) {
  const router = useRouter();
  const [override, setOverride] = useState<BookingOverride | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [failedPhotoSrc, setFailedPhotoSrc] = useState<string | null>(null);

  // Ref lock prevents same-render double clicks; sequence counter drops superseded responses.
  const refreshLockRef = useRef(false);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const refreshSeqRef = useRef(0);

  const hasMatchingOverride =
    override !== null && override.baseBooking === initialBooking;
  const booking = hasMatchingOverride ? override.booking : initialBooking;
  const refreshError = hasMatchingOverride ? override.error : null;

  useEffect(() => {
    return () => {
      refreshSeqRef.current += 1;
      refreshAbortRef.current?.abort();
      refreshLockRef.current = false;
      setIsRefreshing(false);
    };
  }, [initialBooking.id]);

  async function handleRefreshStatus() {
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
      const result = await fetchGuestBookingDetail(booking.id, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (seq !== refreshSeqRef.current) {
        return;
      }

      if (result.ok) {
        setOverride({
          baseBooking: initialBooking,
          booking: result.data.booking,
          error: null,
        });
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      setOverride({
        baseBooking: initialBooking,
        booking,
        error: result.message,
      });
    } catch (error) {
      if (isAbortError(error, controller.signal) || seq !== refreshSeqRef.current) {
        return;
      }

      setOverride({
        baseBooking: initialBooking,
        booking,
        error: REFRESH_ERROR_MESSAGE,
      });
    } finally {
      if (seq === refreshSeqRef.current) {
        refreshLockRef.current = false;
        setIsRefreshing(false);
      }
    }
  }

  const coverSrc = resolveListingPhotoSrc(
    booking.listing.cover_photo_url,
    apiBaseUrl,
  );
  const showCover = coverSrc !== null && failedPhotoSrc !== coverSrc;
  const statusLabel = BOOKING_STATUS_LABELS[booking.status];
  const statusBadgeClass = STATUS_BADGE_CLASSES[booking.status];
  const subtotalCents = booking.nightly_price_snapshot_cents * booking.nights;
  const isAddressHidden =
    booking.status !== "confirmed" && booking.status !== "completed";

  return (
    <article aria-label={booking.listing.title} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/trips"
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Back to Trips
        </Link>

        <button
          type="button"
          onClick={() => {
            void handleRefreshStatus();
          }}
          disabled={isRefreshing}
          className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isRefreshing ? "Refreshing..." : "Refresh status"}
        </button>
      </div>

      {justCreated ? (
        <div
          role="status"
          className="rounded-2xl border border-success-border bg-success-surface p-4 text-sm font-medium text-success sm:p-5"
        >
          Booking request sent! Your request is waiting for the host&apos;s
          response.
        </div>
      ) : null}

      {refreshError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger-border bg-danger-surface p-4 text-sm text-danger sm:p-5"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">Unable to refresh trip status</p>
            <p className="leading-relaxed">{refreshError}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              void handleRefreshStatus();
            }}
            disabled={isRefreshing}
            className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isRefreshing ? "Retrying..." : "Retry"}
          </button>
        </div>
      ) : null}

      <section className="overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-2xs">
        <div className="grid gap-0 sm:grid-cols-[240px_1fr]">
          <div className="relative aspect-[16/10] w-full bg-surface-subtle sm:aspect-auto sm:min-h-52">
            {showCover ? (
              <Image
                src={coverSrc}
                alt={booking.listing.title}
                fill
                unoptimized
                sizes="(max-width: 639px) 100vw, 240px"
                className="object-cover"
                onError={() => {
                  setFailedPhotoSrc(coverSrc);
                }}
              />
            ) : (
              <div className="flex h-full min-h-40 items-center justify-center px-4 text-center text-xs font-medium text-ink-muted">
                No listing photo
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-col justify-between gap-4 p-5 sm:p-6">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${statusBadgeClass}`}
                >
                  {statusLabel}
                </span>
                <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  {PROPERTY_TYPE_LABELS[booking.listing.property_type]}
                </span>
              </div>

              <h1 className="break-words text-xl font-bold tracking-tight text-ink sm:text-2xl">
                {booking.listing.title}
              </h1>

              <p className="break-words text-sm text-ink-muted">
                {booking.listing.neighborhood}, {booking.listing.city}
              </p>

              {booking.status === "pending" ? (
                <p className="text-sm font-medium text-warning">
                  Expires {safeFormatUtcDateTime(booking.expires_at)}
                </p>
              ) : null}

              {booking.confirmed_at ? (
                <p className="text-sm font-medium text-success">
                  Confirmed {safeFormatUtcDateTime(booking.confirmed_at)}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
              <Link
                href={`/listings/${booking.listing_id}`}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                View listing
              </Link>
            </div>
          </div>
        </div>
      </section>

      {isAddressHidden ? (
        <section
          aria-labelledby="trip-privacy-heading"
          className="rounded-2xl border border-border bg-surface-subtle p-5"
        >
          <h2
            id="trip-privacy-heading"
            className="text-sm font-semibold text-ink"
          >
            Address &amp; check-in privacy
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
            Exact street address and check-in instructions are shared after the
            host confirms your booking.
          </p>
        </section>
      ) : booking.full_address ? (
        <section
          aria-labelledby="trip-address-heading"
          className="space-y-4 rounded-2xl border border-success-border bg-success-surface p-5 sm:p-6"
        >
          <div className="space-y-1">
            <h2
              id="trip-address-heading"
              className="text-base font-semibold text-ink"
            >
              Address &amp; check-in details
            </h2>
            <p className="text-xs font-medium text-success">
              {booking.status === "completed"
                ? "Unlocked for your completed stay"
                : "Unlocked for your confirmed stay"}
            </p>
          </div>

          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Exact street address
              </dt>
              <dd className="break-words font-semibold text-ink">
                {booking.full_address}
              </dd>
            </div>
            <div className="min-w-0 space-y-1">
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Check-in instructions
              </dt>
              <dd className="whitespace-pre-line break-words text-sm leading-relaxed text-ink">
                {booking.check_in_instructions?.trim() ? (
                  booking.check_in_instructions
                ) : (
                  <span className="text-ink-muted">
                    No special check-in instructions provided.
                  </span>
                )}
              </dd>
            </div>
          </dl>
        </section>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="trip-schedule-heading"
          className="space-y-4 rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
        >
          <h2
            id="trip-schedule-heading"
            className="text-base font-semibold text-ink"
          >
            Trip schedule
          </h2>

          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div className="space-y-1">
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Check-in
              </dt>
              <dd className="font-semibold text-ink">
                {safeFormatIsoDate(booking.check_in)}
              </dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Check-out
              </dt>
              <dd className="font-semibold text-ink">
                {safeFormatIsoDate(booking.check_out)}
              </dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Nights
              </dt>
              <dd className="font-semibold text-ink">
                {formatPlural(booking.nights, "night", "nights")}
              </dd>
            </div>
            <div className="space-y-1">
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Guests
              </dt>
              <dd className="font-semibold text-ink">
                {formatPlural(booking.guests_count, "guest", "guests")}
              </dd>
            </div>
          </dl>

          <div className="border-t border-border pt-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Hosted by
            </p>
            <div className="mt-2.5 flex min-w-0 items-center gap-3">
              <UserAvatar
                fullName={booking.host.full_name}
                avatarUrl={booking.host.avatar_url}
                apiBaseUrl={apiBaseUrl}
                size="md"
              />
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold text-ink">
                  {booking.host.full_name}
                </p>
                <p className="text-xs text-ink-muted">Host</p>
              </div>
            </div>
          </div>

          {booking.guest_note ? (
            <div className="border-t border-border pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Message for host
              </h3>
              <p className="mt-1.5 whitespace-pre-line break-words text-sm leading-relaxed text-ink">
                {booking.guest_note}
              </p>
            </div>
          ) : null}

          {booking.host_decline_reason ? (
            <div className="border-t border-border pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-danger">
                Host decline reason
              </h3>
              <p className="mt-1.5 whitespace-pre-line break-words text-sm leading-relaxed text-ink">
                {booking.host_decline_reason}
              </p>
            </div>
          ) : null}

          {booking.cancel_reason ? (
            <div className="border-t border-border pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Cancellation reason
              </h3>
              <p className="mt-1.5 whitespace-pre-line break-words text-sm leading-relaxed text-ink">
                {booking.cancel_reason}
              </p>
            </div>
          ) : null}
        </section>

        <div className="space-y-6">
          <section
            aria-labelledby="trip-price-heading"
            className="space-y-4 rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
          >
            <div>
              <h2
                id="trip-price-heading"
                className="text-base font-semibold text-ink"
              >
                Locked-in price breakdown
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                Pricing was locked in when your booking request was submitted.
              </p>
            </div>

            <dl className="space-y-2.5 rounded-xl border border-border bg-surface p-4 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-ink-muted">
                  {formatUsdCents(booking.nightly_price_snapshot_cents)} ×{" "}
                  {formatPlural(booking.nights, "night", "nights")}
                </dt>
                <dd className="font-medium text-ink">
                  {formatUsdCents(subtotalCents)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-ink-muted">Cleaning fee</dt>
                <dd className="font-medium text-ink">
                  {formatUsdCents(booking.cleaning_fee_snapshot_cents)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border pt-2.5 text-base font-bold text-ink">
                <dt>Total</dt>
                <dd>{formatUsdCents(booking.total_price_cents)}</dd>
              </div>
            </dl>
          </section>

          <section
            aria-labelledby="trip-policy-heading"
            className="space-y-2 rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
          >
            <h2
              id="trip-policy-heading"
              className="text-base font-semibold text-ink"
            >
              Locked-in cancellation policy
            </h2>
            <p className="text-sm font-semibold text-ink">
              {CANCELLATION_POLICY_LABELS[booking.cancellation_policy_snapshot]}
            </p>
            <p className="text-sm leading-relaxed text-ink-muted">
              {
                CANCELLATION_POLICY_DESCRIPTIONS[
                  booking.cancellation_policy_snapshot
                ]
              }
            </p>
          </section>
        </div>
      </div>
    </article>
  );
}
