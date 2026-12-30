"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { UserAvatar } from "@/components/user-avatar";
import {
  BOOKING_STATUS_LABELS,
  MAX_HOST_DECLINE_REASON_LENGTH,
  confirmHostBooking,
  declineHostBooking,
  declineHostBookingInputSchema,
  extractUnavailableDates,
  fetchHostBookings,
  findOverlappingPendingBookingIds,
  formatUtcDateTime,
} from "@/lib/api/bookings";
import { isAbortError } from "@/lib/api/health";
import {
  CANCELLATION_POLICY_LABELS,
  PROPERTY_TYPE_LABELS,
  resolveListingPhotoSrc,
} from "@/lib/api/listings";
import { formatIsoDate, formatUsdCents } from "@/lib/format";
import type { BookingStatus, HostBookingDetail } from "@/types/api";

interface HostBookingsWorkspaceProps {
  apiBaseUrl: string;
  initialBookings: HostBookingDetail[];
  initialError: string | null;
}

type HostBookingFilter = "all" | "pending" | "confirmed" | "past";

interface BookingsOverride {
  baseBookings: HostBookingDetail[];
  baseError: string | null;
  bookings: HostBookingDetail[];
  error: string | null;
}

type PendingAction =
  | { kind: "confirm"; bookingId: string }
  | { kind: "decline"; bookingId: string };

type RetryableAction =
  | { kind: "confirm"; booking: HostBookingDetail }
  | { kind: "decline"; booking: HostBookingDetail; reason: string };

interface ActionAlertState {
  title: string;
  message: string;
  retryAction: RetryableAction | null;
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

const LOAD_ERROR_MESSAGE =
  "Unable to load booking requests from the local Mini-airbnb API. Check that the server is running and try again.";

const ACTION_NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

const PAST_STATUSES = new Set<BookingStatus>([
  "declined",
  "expired",
  "cancelled_by_guest",
  "cancelled_by_host",
  "completed",
]);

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

function matchesFilter(
  booking: HostBookingDetail,
  filter: HostBookingFilter,
): boolean {
  if (filter === "all") {
    return true;
  }
  if (filter === "pending") {
    return booking.status === "pending";
  }
  if (filter === "confirmed") {
    return booking.status === "confirmed";
  }
  return PAST_STATUSES.has(booking.status);
}

function buildConflictAlertMessage(
  code: string,
  fallbackMessage: string,
  details?: Record<string, unknown>,
): { title: string; message: string } {
  if (code === "BOOKING_DATES_UNAVAILABLE") {
    const unavailableDates = extractUnavailableDates(details);
    const formattedDates =
      unavailableDates.length > 0
        ? ` Unavailable dates: ${unavailableDates.map(safeFormatIsoDate).join(", ")}.`
        : "";
    return {
      title: "Dates are unavailable",
      message: `${fallbackMessage}${formattedDates}`,
    };
  }

  if (code === "BOOKING_EXPIRED") {
    return {
      title: "Booking request expired",
      message: fallbackMessage,
    };
  }

  if (code === "BOOKING_CONFLICT") {
    return {
      title: "Booking conflict",
      message: fallbackMessage,
    };
  }

  if (code === "BOOKING_INVALID_STATE") {
    return {
      title: "Booking status changed",
      message: fallbackMessage,
    };
  }

  return {
    title: "Action could not be completed",
    message: fallbackMessage,
  };
}

export function HostBookingsWorkspace({
  apiBaseUrl,
  initialBookings,
  initialError,
}: HostBookingsWorkspaceProps) {
  const router = useRouter();
  const [override, setOverride] = useState<BookingsOverride | null>(null);
  const [activeFilter, setActiveFilter] = useState<HostBookingFilter>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(
    null,
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusFocusCount, setStatusFocusCount] = useState(0);
  const [actionAlert, setActionAlert] = useState<ActionAlertState | null>(null);
  const [alertFocusCount, setAlertFocusCount] = useState(0);
  const [decliningBookingId, setDecliningBookingId] = useState<string | null>(
    null,
  );
  const [declineReason, setDeclineReason] = useState("");
  const [declineValidationError, setDeclineValidationError] = useState<
    string | null
  >(null);
  const [failedImageUrls, setFailedImageUrls] = useState<
    Readonly<Record<string, true>>
  >({});

  // Ref locks prevent same-render double clicks; sequence counters drop superseded refresh responses.
  const refreshLockRef = useRef(false);
  const actionLockRef = useRef(false);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const actionAbortRef = useRef<AbortController | null>(null);
  const refreshSeqRef = useRef(0);
  const statusBannerRef = useRef<HTMLDivElement | null>(null);
  const alertBannerRef = useRef<HTMLDivElement | null>(null);
  const declineTriggerRefs = useRef<Map<string, HTMLButtonElement | null>>(
    new Map(),
  );

  const hasMatchingOverride =
    override !== null &&
    override.baseBookings === initialBookings &&
    override.baseError === initialError;
  const bookings = hasMatchingOverride ? override.bookings : initialBookings;
  const loadError = hasMatchingOverride ? override.error : initialError;

  useEffect(() => {
    return () => {
      refreshAbortRef.current?.abort();
      actionAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    // Move keyboard focus explicitly when Confirm/Decline buttons unmount after an action succeeds.
    if (statusFocusCount > 0) {
      statusBannerRef.current?.focus();
    }
  }, [statusFocusCount]);

  useEffect(() => {
    // Move focus to action errors so alerts are announced and scrolled into view on long lists.
    if (alertFocusCount > 0) {
      alertBannerRef.current?.focus();
    }
  }, [alertFocusCount]);

  function showActionAlert(nextAlert: ActionAlertState) {
    setActionAlert(nextAlert);
    setAlertFocusCount((count) => count + 1);
  }

  const filterCounts = useMemo(() => {
    let pending = 0;
    let confirmed = 0;
    let past = 0;
    for (const booking of bookings) {
      if (booking.status === "pending") {
        pending += 1;
      } else if (booking.status === "confirmed") {
        confirmed += 1;
      } else {
        past += 1;
      }
    }
    return {
      all: bookings.length,
      pending,
      confirmed,
      past,
    };
  }, [bookings]);

  const overlappingPendingIds = useMemo(
    () => findOverlappingPendingBookingIds(bookings),
    [bookings],
  );

  const visibleBookings = useMemo(
    () => bookings.filter((booking) => matchesFilter(booking, activeFilter)),
    [bookings, activeFilter],
  );

  async function syncHostBookings(
    fallbackBookings: HostBookingDetail[],
    options: { clearActionFeedback: boolean },
  ): Promise<void> {
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    const seq = ++refreshSeqRef.current;

    try {
      const result = await fetchHostBookings(undefined, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (seq !== refreshSeqRef.current) {
        return;
      }

      if (result.ok) {
        setOverride({
          baseBookings: initialBookings,
          baseError: initialError,
          bookings: result.data.bookings,
          error: null,
        });
        if (options.clearActionFeedback) {
          setActionAlert(null);
        }
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      setOverride({
        baseBookings: initialBookings,
        baseError: initialError,
        bookings: fallbackBookings,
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
        baseBookings: initialBookings,
        baseError: initialError,
        bookings: fallbackBookings,
        error: LOAD_ERROR_MESSAGE,
      });
    }
  }

  async function handleRefresh() {
    if (refreshLockRef.current || actionLockRef.current) {
      return;
    }

    refreshLockRef.current = true;
    setIsRefreshing(true);

    try {
      await syncHostBookings(bookings, { clearActionFeedback: true });
    } finally {
      refreshLockRef.current = false;
      setIsRefreshing(false);
    }
  }

  async function handleConfirmBooking(booking: HostBookingDetail) {
    if (actionLockRef.current) {
      return;
    }

    actionLockRef.current = true;
    setPendingAction({ kind: "confirm", bookingId: booking.id });
    setActionAlert(null);
    setStatusMessage(null);

    // Abort any older refresh so a stale response cannot overwrite this mutation.
    refreshSeqRef.current += 1;
    refreshAbortRef.current?.abort();

    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;

    try {
      const result = await confirmHostBooking(booking.id, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (result.ok) {
        const updatedBookings = bookings.map((item) =>
          item.id === result.data.booking.id ? result.data.booking : item,
        );
        setOverride({
          baseBookings: initialBookings,
          baseError: initialError,
          bookings: updatedBookings,
          error: null,
        });
        setDecliningBookingId(null);
        setDeclineReason("");
        setDeclineValidationError(null);

        const autoDeclinedSuffix =
          result.data.auto_declined_count > 0
            ? ` ${formatPlural(result.data.auto_declined_count, "overlapping pending request was", "overlapping pending requests were")} automatically declined.`
            : "";
        setStatusMessage(
          `Booking confirmed for ${booking.guest.full_name}.${autoDeclinedSuffix}`,
        );
        setStatusFocusCount((count) => count + 1);

        // Re-read the full list so auto-declined bookings and tab counts stay exact.
        await syncHostBookings(updatedBookings, { clearActionFeedback: false });
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      if (result.kind === "network") {
        showActionAlert({
          title: "Unable to confirm booking",
          message: result.message,
          retryAction: { kind: "confirm", booking },
        });
        return;
      }

      if (result.status === 409) {
        const alertInfo = buildConflictAlertMessage(
          result.code,
          result.message,
          result.details,
        );
        showActionAlert({
          title: alertInfo.title,
          message: alertInfo.message,
          retryAction: null,
        });
        setDecliningBookingId((current) =>
          current === booking.id ? null : current,
        );
        await syncHostBookings(bookings, { clearActionFeedback: false });
        return;
      }

      showActionAlert({
        title: "Unable to confirm booking",
        message: result.message,
        retryAction: null,
      });
    } catch (error) {
      if (!isAbortError(error, controller.signal)) {
        showActionAlert({
          title: "Unable to confirm booking",
          message: ACTION_NETWORK_ERROR_MESSAGE,
          retryAction: { kind: "confirm", booking },
        });
      }
    } finally {
      actionLockRef.current = false;
      setPendingAction(null);
    }
  }

  async function handleDeclineBooking(
    booking: HostBookingDetail,
    rawReason: string,
  ) {
    if (actionLockRef.current) {
      return;
    }

    const parsedInput = declineHostBookingInputSchema.safeParse({
      host_decline_reason: rawReason,
    });
    if (!parsedInput.success) {
      const firstError =
        parsedInput.error.issues[0]?.message ?? "Invalid decline reason.";
      setDeclineValidationError(firstError);
      return;
    }

    actionLockRef.current = true;
    setPendingAction({ kind: "decline", bookingId: booking.id });
    setDeclineValidationError(null);
    setActionAlert(null);
    setStatusMessage(null);

    refreshSeqRef.current += 1;
    refreshAbortRef.current?.abort();

    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;

    try {
      const result = await declineHostBooking(
        booking.id,
        { host_decline_reason: parsedInput.data.host_decline_reason },
        {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        },
      );

      if (result.ok) {
        const updatedBookings = bookings.map((item) =>
          item.id === result.data.booking.id ? result.data.booking : item,
        );
        setOverride({
          baseBookings: initialBookings,
          baseError: initialError,
          bookings: updatedBookings,
          error: null,
        });
        setDecliningBookingId(null);
        setDeclineReason("");
        setDeclineValidationError(null);
        setStatusMessage(
          `Booking request from ${booking.guest.full_name} was declined.`,
        );
        setStatusFocusCount((count) => count + 1);

        await syncHostBookings(updatedBookings, { clearActionFeedback: false });
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      if (result.kind === "network") {
        showActionAlert({
          title: "Unable to decline booking",
          message: result.message,
          retryAction: { kind: "decline", booking, reason: rawReason },
        });
        return;
      }

      if (result.status === 400 && result.fieldErrors.host_decline_reason) {
        setDeclineValidationError(result.fieldErrors.host_decline_reason);
        return;
      }

      if (result.status === 409) {
        const alertInfo = buildConflictAlertMessage(
          result.code,
          result.message,
          result.details,
        );
        showActionAlert({
          title: alertInfo.title,
          message: alertInfo.message,
          retryAction: null,
        });
        setDecliningBookingId(null);
        setDeclineReason("");
        await syncHostBookings(bookings, { clearActionFeedback: false });
        return;
      }

      showActionAlert({
        title: "Unable to decline booking",
        message: result.message,
        retryAction: null,
      });
    } catch (error) {
      if (!isAbortError(error, controller.signal)) {
        showActionAlert({
          title: "Unable to decline booking",
          message: ACTION_NETWORK_ERROR_MESSAGE,
          retryAction: { kind: "decline", booking, reason: rawReason },
        });
      }
    } finally {
      actionLockRef.current = false;
      setPendingAction(null);
    }
  }

  function handleOpenDeclineForm(bookingId: string) {
    if (pendingAction !== null) {
      return;
    }
    setActionAlert(null);
    setDecliningBookingId(bookingId);
    setDeclineReason("");
    setDeclineValidationError(null);
  }

  function handleCancelDeclineForm(bookingId: string) {
    setDecliningBookingId(null);
    setDeclineReason("");
    setDeclineValidationError(null);
    requestAnimationFrame(() => {
      declineTriggerRefs.current.get(bookingId)?.focus();
    });
  }

  const isBusy = pendingAction !== null;

  const filterTabs: ReadonlyArray<{
    id: HostBookingFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: "All", count: filterCounts.all },
    { id: "pending", label: "Pending", count: filterCounts.pending },
    { id: "confirmed", label: "Confirmed", count: filterCounts.confirmed },
    { id: "past", label: "Past", count: filterCounts.past },
  ];

  const emptyStateCopy: Readonly<
    Record<HostBookingFilter, { heading: string; body: string }>
  > = {
    all: {
      heading: "No booking requests yet",
      body: "When guests request to stay at one of your published listings, their requests will appear here for approval.",
    },
    pending: {
      heading: "No pending requests",
      body: "You are all caught up. New guest requests will appear here awaiting your confirmation or decline.",
    },
    confirmed: {
      heading: "No confirmed bookings yet",
      body: "Confirmed stays will appear here with guest details, locked-in pricing, and dates.",
    },
    past: {
      heading: "No past or declined requests",
      body: "Declined, expired, cancelled, and completed bookings will appear here.",
    },
  };

  return (
    <section aria-label="Host booking requests" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter booking requests"
          className="flex min-w-0 flex-wrap items-center gap-2"
        >
          {filterTabs.map((tab) => {
            const isActive = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setActiveFilter(tab.id);
                }}
                className={
                  isActive
                    ? "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    : "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                }
              >
                <span>{tab.label}</span>
                <span
                  className={
                    isActive
                      ? "rounded-full bg-surface-elevated/20 px-2 py-0.5 text-xs font-semibold text-accent-ink"
                      : "rounded-full bg-surface-subtle px-2 py-0.5 text-xs font-semibold text-ink-muted"
                  }
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            void handleRefresh();
          }}
          disabled={isRefreshing || isBusy}
          className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isRefreshing ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {statusMessage ? (
        <div
          ref={statusBannerRef}
          tabIndex={-1}
          role="status"
          className="rounded-2xl border border-success-border bg-success-surface p-4 text-sm font-medium text-success focus:outline-none sm:p-5"
        >
          {statusMessage}
        </div>
      ) : null}

      {actionAlert ? (
        <div
          ref={alertBannerRef}
          tabIndex={-1}
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger-border bg-danger-surface p-4 text-sm text-danger focus:outline-none sm:p-5"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">{actionAlert.title}</p>
            <p className="leading-relaxed">{actionAlert.message}</p>
          </div>
          {actionAlert.retryAction ? (
            <button
              type="button"
              onClick={() => {
                const retry = actionAlert.retryAction;
                if (!retry) {
                  return;
                }
                if (retry.kind === "confirm") {
                  void handleConfirmBooking(retry.booking);
                } else {
                  void handleDeclineBooking(retry.booking, retry.reason);
                }
              }}
              disabled={isBusy}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isBusy ? "Retrying..." : "Retry"}
            </button>
          ) : null}
        </div>
      ) : null}

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger-border bg-danger-surface p-4 text-sm text-danger sm:p-5"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">Unable to load booking requests</p>
            <p className="leading-relaxed">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              void handleRefresh();
            }}
            disabled={isRefreshing || isBusy}
            className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isRefreshing ? "Retrying..." : "Retry"}
          </button>
        </div>
      ) : null}

      {!loadError && visibleBookings.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-ink">
            {emptyStateCopy[activeFilter].heading}
          </h2>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
            {emptyStateCopy[activeFilter].body}
          </p>
          {activeFilter === "all" ? (
            <div className="mt-5">
              <Link
                href="/host"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Manage listings
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}

      {visibleBookings.length > 0 ? (
        <ul className="space-y-4">
          {visibleBookings.map((booking) => {
            const coverSrc = resolveListingPhotoSrc(
              booking.listing.cover_photo_url,
              apiBaseUrl,
            );
            const showCover = coverSrc !== null && !failedImageUrls[coverSrc];
            const statusLabel = BOOKING_STATUS_LABELS[booking.status];
            const statusBadgeClass = STATUS_BADGE_CLASSES[booking.status];
            const hasOverlapWarning = overlappingPendingIds.has(booking.id);
            const isConfirmingThis =
              pendingAction?.kind === "confirm" &&
              pendingAction.bookingId === booking.id;
            const isDecliningThis =
              pendingAction?.kind === "decline" &&
              pendingAction.bookingId === booking.id;
            const isDeclineFormOpen =
              booking.status === "pending" && decliningBookingId === booking.id;
            const reasonFieldId = `decline-reason-${booking.id}`;

            return (
              <li key={booking.id}>
                <article
                  aria-label={`${booking.listing.title} — ${booking.guest.full_name}`}
                  className="overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-2xs"
                >
                  <div className="flex flex-col sm:flex-row">
                    <div className="relative aspect-[16/10] w-full shrink-0 bg-surface-subtle sm:aspect-auto sm:w-52">
                      {showCover ? (
                        <Image
                          src={coverSrc}
                          alt={booking.listing.title}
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
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                              {
                                PROPERTY_TYPE_LABELS[
                                  booking.listing.property_type
                                ]
                              }
                            </p>
                            <h2 className="break-words text-base font-semibold text-ink sm:text-lg">
                              {booking.listing.title}
                            </h2>
                            <p className="break-words text-sm text-ink-muted">
                              {booking.listing.neighborhood},{" "}
                              {booking.listing.city}
                            </p>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                            <span
                              className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${statusBadgeClass}`}
                            >
                              {statusLabel}
                            </span>
                            {hasOverlapWarning ? (
                              <span className="inline-flex items-center rounded-full border border-warning-border bg-warning-surface px-3 py-1 text-xs font-semibold text-warning">
                                Overlapping pending dates
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-border bg-surface px-3 py-2.5">
                          <UserAvatar
                            fullName={booking.guest.full_name}
                            avatarUrl={booking.guest.avatar_url}
                            apiBaseUrl={apiBaseUrl}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold text-ink">
                              {booking.guest.full_name}
                            </p>
                            <p className="text-xs text-ink-muted">Guest</p>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink">
                          <p className="font-medium">
                            {safeFormatIsoDate(booking.check_in)} –{" "}
                            {safeFormatIsoDate(booking.check_out)}
                          </p>
                          <p className="text-ink-muted">
                            {formatPlural(booking.nights, "night", "nights")} ·{" "}
                            {formatPlural(
                              booking.guests_count,
                              "guest",
                              "guests",
                            )}
                          </p>
                        </div>

                        {booking.status === "pending" ? (
                          <p className="text-xs font-medium text-warning">
                            Expires {safeFormatUtcDateTime(booking.expires_at)}
                          </p>
                        ) : null}

                        {booking.status === "confirmed" &&
                        booking.confirmed_at ? (
                          <p className="text-xs font-medium text-success">
                            Confirmed{" "}
                            {safeFormatUtcDateTime(booking.confirmed_at)}
                          </p>
                        ) : null}

                        {hasOverlapWarning ? (
                          <p className="text-xs leading-relaxed text-warning">
                            Confirming this request will automatically decline
                            other pending requests with overlapping dates on
                            this listing.
                          </p>
                        ) : null}

                        {booking.guest_note ? (
                          <div className="rounded-xl border border-border bg-surface p-3 text-sm">
                            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                              Message from guest
                            </p>
                            <p className="mt-1 whitespace-pre-line break-words leading-relaxed text-ink">
                              {booking.guest_note}
                            </p>
                          </div>
                        ) : null}

                        {booking.host_decline_reason ? (
                          <div className="rounded-xl border border-danger-border bg-danger-surface p-3 text-sm">
                            <p className="text-xs font-semibold uppercase tracking-wider text-danger">
                              Decline reason
                            </p>
                            <p className="mt-1 whitespace-pre-line break-words leading-relaxed text-ink">
                              {booking.host_decline_reason}
                            </p>
                          </div>
                        ) : null}

                        {booking.cancel_reason ? (
                          <div className="rounded-xl border border-border bg-surface p-3 text-sm">
                            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                              Cancellation reason
                            </p>
                            <p className="mt-1 whitespace-pre-line break-words leading-relaxed text-ink">
                              {booking.cancel_reason}
                            </p>
                          </div>
                        ) : null}
                      </div>

                      <div className="space-y-3 border-t border-border pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-base font-bold text-ink">
                              {formatUsdCents(booking.total_price_cents)}{" "}
                              <span className="text-xs font-normal text-ink-muted">
                                total
                              </span>
                            </p>
                            <p className="text-xs text-ink-muted">
                              {
                                CANCELLATION_POLICY_LABELS[
                                  booking.cancellation_policy_snapshot
                                ]
                              }{" "}
                              cancellation
                            </p>
                          </div>

                          {booking.status === "pending" &&
                          !isDeclineFormOpen ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  void handleConfirmBooking(booking);
                                }}
                                disabled={isBusy}
                                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {isConfirmingThis
                                  ? "Confirming..."
                                  : "Confirm booking"}
                              </button>
                              <button
                                ref={(node) => {
                                  if (node) {
                                    declineTriggerRefs.current.set(
                                      booking.id,
                                      node,
                                    );
                                  } else {
                                    declineTriggerRefs.current.delete(
                                      booking.id,
                                    );
                                  }
                                }}
                                type="button"
                                onClick={() => {
                                  handleOpenDeclineForm(booking.id);
                                }}
                                disabled={isBusy}
                                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                Decline
                              </button>
                            </div>
                          ) : null}
                        </div>

                        {isDeclineFormOpen ? (
                          <form
                            onSubmit={(event) => {
                              event.preventDefault();
                              void handleDeclineBooking(booking, declineReason);
                            }}
                            className="space-y-3 rounded-xl border border-border bg-surface p-4"
                          >
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label
                                  htmlFor={reasonFieldId}
                                  className="text-sm font-semibold text-ink"
                                >
                                  Reason for declining (optional)
                                </label>
                                <span className="text-xs text-ink-muted">
                                  {declineReason.length} /{" "}
                                  {MAX_HOST_DECLINE_REASON_LENGTH}
                                </span>
                              </div>
                              <textarea
                                id={reasonFieldId}
                                rows={3}
                                maxLength={MAX_HOST_DECLINE_REASON_LENGTH}
                                value={declineReason}
                                onChange={(event) => {
                                  setDeclineReason(event.target.value);
                                  if (declineValidationError) {
                                    setDeclineValidationError(null);
                                  }
                                }}
                                disabled={isBusy}
                                placeholder="Share an optional note for the guest (e.g., maintenance planned)."
                                className="w-full rounded-xl border border-border bg-surface-elevated px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
                              />
                              {declineValidationError ? (
                                <p
                                  role="alert"
                                  className="text-xs font-medium text-danger"
                                >
                                  {declineValidationError}
                                </p>
                              ) : null}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="submit"
                                disabled={isBusy}
                                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-danger-surface px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-border/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {isDecliningThis
                                  ? "Declining..."
                                  : "Confirm decline"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleCancelDeclineForm(booking.id);
                                }}
                                disabled={isBusy}
                                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        ) : null}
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
