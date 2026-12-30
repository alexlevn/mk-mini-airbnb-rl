"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { MessageActionButton } from "@/features/inbox";
import {
  BOOKING_STATUS_GROUPS,
  BOOKING_STATUS_GROUP_LABELS,
  BOOKING_STATUS_LABELS,
  CANCEL_PENALTY_TYPE_LABELS,
  MAX_CANCEL_REASON_LENGTH,
  MAX_HOST_DECLINE_REASON_LENGTH,
  cancelHostBooking,
  confirmHostBooking,
  countBookingsByGroup,
  declineHostBooking,
  declineHostBookingInputSchema,
  extractUnavailableDates,
  fetchHostBookings,
  findOverlappingPendingBookingIds,
  formatUtcDateTime,
  hostCancelBookingInputSchema,
  matchesBookingStatusGroup,
} from "@/lib/api/bookings";
import { isAbortError } from "@/lib/api/health";
import {
  CANCELLATION_POLICY_LABELS,
  PROPERTY_TYPE_LABELS,
  resolveListingPhotoSrc,
} from "@/lib/api/listings";
import { formatIsoDate, formatUsdCents } from "@/lib/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type {
  BookingStatus,
  BookingStatusGroup,
  HostBookingDetail,
} from "@/types/api";

interface HostBookingsWorkspaceProps {
  apiBaseUrl: string;
  initialBookings: HostBookingDetail[];
  initialError: string | null;
  highlightedBookingId?: string | null;
}

type HostBookingFilter = "all" | BookingStatusGroup;

interface HostBookingFilterState {
  baseHighlightedBookingId: string | null;
  filter: HostBookingFilter;
}

interface BookingsOverride {
  baseBookings: HostBookingDetail[];
  baseError: string | null;
  bookings: HostBookingDetail[];
  error: string | null;
}

type PendingAction =
  | { kind: "confirm"; bookingId: string }
  | { kind: "decline"; bookingId: string }
  | { kind: "cancel"; bookingId: string };

type RetryableAction =
  | { kind: "confirm"; booking: HostBookingDetail }
  | { kind: "decline"; booking: HostBookingDetail; reason: string }
  | { kind: "cancel"; booking: HostBookingDetail; reason: string };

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

const EMPTY_STATE_COPY: Readonly<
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
  upcoming: {
    heading: "No upcoming stays",
    body: "Confirmed stays will appear here with guest details, locked-in pricing, and dates.",
  },
  completed: {
    heading: "No completed stays yet",
    body: "Completed stays will appear here once a confirmed guest stay passes its check-out date.",
  },
  cancelled: {
    heading: "No cancelled or past requests",
    body: "Declined, expired, and cancelled bookings will appear here.",
  },
};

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
  highlightedBookingId = null,
}: HostBookingsWorkspaceProps) {
  const router = useRouter();
  const isHydrated = useHydrated();
  const [override, setOverride] = useState<BookingsOverride | null>(null);
  const [filterState, setFilterState] = useState<HostBookingFilterState>({
    baseHighlightedBookingId: highlightedBookingId,
    filter: "all",
  });
  const activeFilter: HostBookingFilter =
    filterState.baseHighlightedBookingId === highlightedBookingId
      ? filterState.filter
      : "all";
  const setActiveFilter = (nextFilter: HostBookingFilter) => {
    setFilterState({
      baseHighlightedBookingId: highlightedBookingId,
      filter: nextFilter,
    });
  };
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
  const [cancellingBookingId, setCancellingBookingId] = useState<string | null>(
    null,
  );
  const [cancelReason, setCancelReason] = useState("");
  const [cancelValidationError, setCancelValidationError] = useState<
    string | null
  >(null);
  const [failedImageUrls, setFailedImageUrls] = useState<
    Readonly<Record<string, true>>
  >({});

  // Ref locks prevent same-render double clicks; sequence counters drop superseded responses.
  const refreshLockRef = useRef(false);
  const actionLockRef = useRef(false);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const actionAbortRef = useRef<AbortController | null>(null);
  const refreshSeqRef = useRef(0);
  const actionSeqRef = useRef(0);
  const allTabButtonRef = useRef<HTMLButtonElement | null>(null);
  const highlightedBookingRef = useRef<HTMLElement | null>(null);
  const statusBannerRef = useRef<HTMLDivElement | null>(null);
  const alertBannerRef = useRef<HTMLDivElement | null>(null);
  const declineTriggerRefs = useRef<Map<string, HTMLButtonElement | null>>(
    new Map(),
  );
  const declineReasonInputRefs = useRef<
    Map<string, HTMLTextAreaElement | null>
  >(new Map());
  const cancelTriggerRefs = useRef<Map<string, HTMLButtonElement | null>>(
    new Map(),
  );
  const cancelReasonInputRefs = useRef<Map<string, HTMLTextAreaElement | null>>(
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
      refreshSeqRef.current += 1;
      refreshAbortRef.current?.abort();
      refreshLockRef.current = false;
      actionSeqRef.current += 1;
      actionAbortRef.current?.abort();
      actionLockRef.current = false;
    };
  }, []);

  useEffect(() => {
    // Move keyboard focus explicitly when Confirm/Decline/Cancel controls unmount after an action succeeds.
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

  useEffect(() => {
    if (!highlightedBookingId) {
      return;
    }
    const element = highlightedBookingRef.current;
    if (element && typeof element.scrollIntoView === "function") {
      element.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightedBookingId]);

  function showActionAlert(nextAlert: ActionAlertState) {
    setActionAlert(nextAlert);
    setAlertFocusCount((count) => count + 1);
  }

  const groupCounts = useMemo(() => countBookingsByGroup(bookings), [bookings]);

  const overlappingPendingIds = useMemo(
    () => findOverlappingPendingBookingIds(bookings),
    [bookings],
  );

  const visibleBookings = useMemo(
    () =>
      activeFilter === "all"
        ? bookings
        : bookings.filter((booking) =>
            matchesBookingStatusGroup(booking.status, activeFilter),
          ),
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
        const refreshedById = new Map(
          result.data.bookings.map((item) => [item.id, item]),
        );
        setOverride({
          baseBookings: initialBookings,
          baseError: initialError,
          bookings: result.data.bookings,
          error: null,
        });
        setDecliningBookingId((current) => {
          if (current && refreshedById.get(current)?.status === "pending") {
            return current;
          }
          return null;
        });
        setCancellingBookingId((current) => {
          if (current && refreshedById.get(current)?.status === "confirmed") {
            return current;
          }
          return null;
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
    const actionSeq = ++actionSeqRef.current;

    try {
      const result = await confirmHostBooking(booking.id, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (actionSeq !== actionSeqRef.current) {
        return;
      }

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
        setCancellingBookingId(null);
        setCancelReason("");
        setCancelValidationError(null);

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
      if (
        !isAbortError(error, controller.signal) &&
        actionSeq === actionSeqRef.current
      ) {
        showActionAlert({
          title: "Unable to confirm booking",
          message: ACTION_NETWORK_ERROR_MESSAGE,
          retryAction: { kind: "confirm", booking },
        });
      }
    } finally {
      if (actionSeq === actionSeqRef.current) {
        actionLockRef.current = false;
        setPendingAction(null);
      }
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
      declineReasonInputRefs.current.get(booking.id)?.focus();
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
    const actionSeq = ++actionSeqRef.current;

    try {
      const result = await declineHostBooking(
        booking.id,
        { host_decline_reason: parsedInput.data.host_decline_reason },
        {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        },
      );

      if (actionSeq !== actionSeqRef.current) {
        return;
      }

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
        setCancellingBookingId(null);
        setCancelReason("");
        setCancelValidationError(null);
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
        declineReasonInputRefs.current.get(booking.id)?.focus();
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
        setDeclineValidationError(null);
        await syncHostBookings(bookings, { clearActionFeedback: false });
        return;
      }

      showActionAlert({
        title: "Unable to decline booking",
        message: result.message,
        retryAction: null,
      });
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        actionSeq === actionSeqRef.current
      ) {
        showActionAlert({
          title: "Unable to decline booking",
          message: ACTION_NETWORK_ERROR_MESSAGE,
          retryAction: { kind: "decline", booking, reason: rawReason },
        });
      }
    } finally {
      if (actionSeq === actionSeqRef.current) {
        actionLockRef.current = false;
        setPendingAction(null);
      }
    }
  }

  async function handleCancelBooking(
    booking: HostBookingDetail,
    rawReason: string,
  ) {
    if (actionLockRef.current) {
      return;
    }

    const parsedInput = hostCancelBookingInputSchema.safeParse({
      cancel_reason: rawReason,
    });
    if (!parsedInput.success) {
      const firstError =
        parsedInput.error.issues[0]?.message ??
        "Please provide a reason for cancelling this confirmed booking.";
      setCancelValidationError(firstError);
      cancelReasonInputRefs.current.get(booking.id)?.focus();
      return;
    }

    actionLockRef.current = true;
    setPendingAction({ kind: "cancel", bookingId: booking.id });
    setCancelValidationError(null);
    setActionAlert(null);
    setStatusMessage(null);

    refreshSeqRef.current += 1;
    refreshAbortRef.current?.abort();

    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    const actionSeq = ++actionSeqRef.current;

    try {
      const result = await cancelHostBooking(
        booking.id,
        { cancel_reason: parsedInput.data.cancel_reason },
        {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        },
      );

      if (actionSeq !== actionSeqRef.current) {
        return;
      }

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
        setCancellingBookingId(null);
        setCancelReason("");
        setCancelValidationError(null);
        setDecliningBookingId(null);
        setDeclineReason("");
        setDeclineValidationError(null);
        setStatusMessage(
          `Confirmed booking for ${booking.guest.full_name} was cancelled and those dates are now available.`,
        );
        setStatusFocusCount((count) => count + 1);

        // Re-read the full list so tab counts and server state stay exact.
        await syncHostBookings(updatedBookings, { clearActionFeedback: false });
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      if (result.kind === "network") {
        showActionAlert({
          title: "Unable to cancel booking",
          message: result.message,
          retryAction: { kind: "cancel", booking, reason: rawReason },
        });
        return;
      }

      if (result.status === 400 && result.fieldErrors.cancel_reason) {
        setCancelValidationError(result.fieldErrors.cancel_reason);
        cancelReasonInputRefs.current.get(booking.id)?.focus();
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
        setCancellingBookingId(null);
        setCancelReason("");
        setCancelValidationError(null);
        await syncHostBookings(bookings, { clearActionFeedback: false });
        return;
      }

      showActionAlert({
        title: "Unable to cancel booking",
        message: result.message,
        retryAction: null,
      });
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        actionSeq === actionSeqRef.current
      ) {
        showActionAlert({
          title: "Unable to cancel booking",
          message: ACTION_NETWORK_ERROR_MESSAGE,
          retryAction: { kind: "cancel", booking, reason: rawReason },
        });
      }
    } finally {
      if (actionSeq === actionSeqRef.current) {
        actionLockRef.current = false;
        setPendingAction(null);
      }
    }
  }

  function handleOpenDeclineForm(bookingId: string) {
    if (actionLockRef.current || pendingAction !== null) {
      return;
    }
    setActionAlert(null);
    // Keep Decline and Cancel forms mutually exclusive across all cards.
    setCancellingBookingId(null);
    setCancelReason("");
    setCancelValidationError(null);
    setDecliningBookingId(bookingId);
    setDeclineReason("");
    setDeclineValidationError(null);
    requestAnimationFrame(() => {
      declineReasonInputRefs.current.get(bookingId)?.focus();
    });
  }

  function handleCancelDeclineForm(bookingId: string) {
    if (actionLockRef.current || pendingAction !== null) {
      return;
    }
    setActionAlert((current) =>
      current?.retryAction?.kind === "decline" ? null : current,
    );
    setDecliningBookingId(null);
    setDeclineReason("");
    setDeclineValidationError(null);
    requestAnimationFrame(() => {
      declineTriggerRefs.current.get(bookingId)?.focus();
    });
  }

  function handleOpenCancelForm(bookingId: string) {
    if (actionLockRef.current || pendingAction !== null) {
      return;
    }
    setActionAlert(null);
    // Keep Decline and Cancel forms mutually exclusive across all cards.
    setDecliningBookingId(null);
    setDeclineReason("");
    setDeclineValidationError(null);
    setCancellingBookingId(bookingId);
    setCancelReason("");
    setCancelValidationError(null);
    requestAnimationFrame(() => {
      cancelReasonInputRefs.current.get(bookingId)?.focus();
    });
  }

  function handleKeepConfirmedBooking(bookingId: string) {
    if (actionLockRef.current || pendingAction !== null) {
      return;
    }
    setActionAlert((current) =>
      current?.retryAction?.kind === "cancel" ? null : current,
    );
    setCancellingBookingId(null);
    setCancelReason("");
    setCancelValidationError(null);
    requestAnimationFrame(() => {
      cancelTriggerRefs.current.get(bookingId)?.focus();
    });
  }

  const isBusy = pendingAction !== null;

  const filterTabs: ReadonlyArray<{
    id: HostBookingFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: "All", count: groupCounts.all },
    ...BOOKING_STATUS_GROUPS.map((group) => ({
      id: group,
      label: BOOKING_STATUS_GROUP_LABELS[group],
      count: groupCounts[group],
    })),
  ];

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
                ref={tab.id === "all" ? allTabButtonRef : undefined}
                type="button"
                aria-pressed={isActive}
                disabled={!isHydrated}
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
          disabled={!isHydrated || isRefreshing || isBusy}
          className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRefreshing || isBusy ? "cursor-not-allowed opacity-60" : ""}`}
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
                } else if (retry.kind === "decline") {
                  void handleDeclineBooking(retry.booking, retry.reason);
                } else {
                  void handleCancelBooking(retry.booking, retry.reason);
                }
              }}
              disabled={!isHydrated || isBusy}
              className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isBusy ? "cursor-not-allowed opacity-60" : ""}`}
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
            disabled={!isHydrated || isRefreshing || isBusy}
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRefreshing || isBusy ? "cursor-not-allowed opacity-60" : ""}`}
          >
            {isRefreshing ? "Retrying..." : "Retry"}
          </button>
        </div>
      ) : null}

      {!loadError && visibleBookings.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-ink">
            {EMPTY_STATE_COPY[activeFilter].heading}
          </h2>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
            {EMPTY_STATE_COPY[activeFilter].body}
          </p>
          <div className="mt-5">
            {activeFilter === "all" || bookings.length === 0 ? (
              <Link
                href="/host"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Manage listings
              </Link>
            ) : (
              <button
                type="button"
                disabled={!isHydrated}
                onClick={() => {
                  setActiveFilter("all");
                  // Move focus explicitly because the empty-state button unmounts when switching back to All.
                  requestAnimationFrame(() => {
                    allTabButtonRef.current?.focus();
                  });
                }}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Show all bookings
              </button>
            )}
          </div>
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
            const isCancellingThis =
              pendingAction?.kind === "cancel" &&
              pendingAction.bookingId === booking.id;
            const isDeclineFormOpen =
              booking.status === "pending" && decliningBookingId === booking.id;
            const isCancelFormOpen =
              booking.status === "confirmed" &&
              cancellingBookingId === booking.id;
            const reasonFieldId = `decline-reason-${booking.id}`;
            const declineErrorId = `decline-error-${booking.id}`;
            const cancelHeadingId = `cancel-confirmed-heading-${booking.id}`;
            const cancelReasonFieldId = `host-cancel-reason-${booking.id}`;
            const cancelErrorId = `host-cancel-error-${booking.id}`;
            const isHighlighted =
              highlightedBookingId !== null &&
              booking.id === highlightedBookingId;

            return (
              <li key={booking.id}>
                <article
                  ref={isHighlighted ? highlightedBookingRef : undefined}
                  aria-label={`${booking.listing.title} — ${booking.guest.full_name}`}
                  data-highlighted={isHighlighted ? "true" : undefined}
                  className={
                    isHighlighted
                      ? "overflow-hidden rounded-2xl border border-accent bg-surface-elevated shadow-2xs ring-2 ring-accent"
                      : "overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-2xs"
                  }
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
                            {isHighlighted ? (
                              <span className="inline-flex items-center rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-ink">
                                From notification
                              </span>
                            ) : null}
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

                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-surface px-3 py-2.5">
                          <div className="flex min-w-0 items-center gap-2.5">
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

                          <MessageActionButton
                            apiBaseUrl={apiBaseUrl}
                            label="Message Guest"
                            input={{ booking_id: booking.id }}
                            variant="secondary"
                          />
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

                        {booking.cancelled_at ? (
                          <p className="text-xs font-medium text-danger">
                            Cancelled{" "}
                            {safeFormatUtcDateTime(booking.cancelled_at)}
                          </p>
                        ) : null}

                        {booking.cancel_penalty_type ? (
                          <p
                            className={
                              booking.cancel_penalty_type === "free_cancel"
                                ? "text-xs font-semibold text-success"
                                : "text-xs font-semibold text-warning"
                            }
                          >
                            {
                              CANCEL_PENALTY_TYPE_LABELS[
                                booking.cancel_penalty_type
                              ]
                            }{" "}
                            ·{" "}
                            {formatUsdCents(booking.cancel_penalty_cents ?? 0)}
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
                              {formatUsdCents(
                                booking.nightly_price_snapshot_cents,
                              )}{" "}
                              × {formatPlural(booking.nights, "night", "nights")}{" "}
                              +{" "}
                              {formatUsdCents(
                                booking.cleaning_fee_snapshot_cents,
                              )}{" "}
                              cleaning fee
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
                                disabled={!isHydrated || isBusy}
                                className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isBusy ? "cursor-not-allowed opacity-60" : ""}`}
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
                                disabled={!isHydrated || isBusy}
                                className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isBusy ? "cursor-not-allowed opacity-60" : ""}`}
                              >
                                Decline
                              </button>
                            </div>
                          ) : null}

                          {booking.status === "confirmed" &&
                          !isCancelFormOpen ? (
                            <button
                              ref={(node) => {
                                if (node) {
                                  cancelTriggerRefs.current.set(
                                    booking.id,
                                    node,
                                  );
                                } else {
                                  cancelTriggerRefs.current.delete(booking.id);
                                }
                              }}
                              type="button"
                              onClick={() => {
                                handleOpenCancelForm(booking.id);
                              }}
                              disabled={!isHydrated || isBusy}
                              className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isBusy ? "cursor-not-allowed opacity-60" : ""}`}
                            >
                              Cancel booking
                            </button>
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
                                ref={(node) => {
                                  if (node) {
                                    declineReasonInputRefs.current.set(
                                      booking.id,
                                      node,
                                    );
                                  } else {
                                    declineReasonInputRefs.current.delete(
                                      booking.id,
                                    );
                                  }
                                }}
                                id={reasonFieldId}
                                rows={3}
                                maxLength={MAX_HOST_DECLINE_REASON_LENGTH}
                                aria-invalid={
                                  declineValidationError ? "true" : undefined
                                }
                                aria-describedby={
                                  declineValidationError
                                    ? declineErrorId
                                    : undefined
                                }
                                value={declineReason}
                                onChange={(event) => {
                                  setDeclineReason(event.target.value);
                                  if (declineValidationError) {
                                    setDeclineValidationError(null);
                                  }
                                  if (
                                    actionAlert?.retryAction?.kind === "decline"
                                  ) {
                                    setActionAlert(null);
                                  }
                                }}
                                disabled={isBusy}
                                placeholder="Share an optional note for the guest (e.g., maintenance planned)."
                                className="w-full rounded-xl border border-border bg-surface-elevated px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
                              />
                              {declineValidationError ? (
                                <p
                                  id={declineErrorId}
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
                                disabled={!isHydrated || isBusy}
                                className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-danger-surface px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-border/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isBusy ? "cursor-not-allowed opacity-60" : ""}`}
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
                                disabled={!isHydrated || isBusy}
                                className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isBusy ? "cursor-not-allowed opacity-60" : ""}`}
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        ) : null}

                        {isCancelFormOpen ? (
                          <form
                            aria-labelledby={cancelHeadingId}
                            onSubmit={(event) => {
                              event.preventDefault();
                              void handleCancelBooking(booking, cancelReason);
                            }}
                            className="space-y-3 rounded-xl border border-danger-border bg-surface p-4"
                          >
                            <div className="space-y-1">
                              <h3
                                id={cancelHeadingId}
                                className="text-sm font-semibold text-ink"
                              >
                                Cancel confirmed booking
                              </h3>
                              <p className="text-xs leading-relaxed text-ink-muted">
                                Cancelling releases these dates on your calendar
                                immediately and notifies the guest with your
                                reason.
                              </p>
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label
                                  htmlFor={cancelReasonFieldId}
                                  className="text-sm font-semibold text-ink"
                                >
                                  Cancellation reason (required)
                                </label>
                                <span className="text-xs text-ink-muted">
                                  {cancelReason.length} /{" "}
                                  {MAX_CANCEL_REASON_LENGTH}
                                </span>
                              </div>
                              <textarea
                                ref={(node) => {
                                  if (node) {
                                    cancelReasonInputRefs.current.set(
                                      booking.id,
                                      node,
                                    );
                                  } else {
                                    cancelReasonInputRefs.current.delete(
                                      booking.id,
                                    );
                                  }
                                }}
                                id={cancelReasonFieldId}
                                rows={3}
                                maxLength={MAX_CANCEL_REASON_LENGTH}
                                aria-required="true"
                                aria-invalid={
                                  cancelValidationError ? "true" : undefined
                                }
                                aria-describedby={
                                  cancelValidationError
                                    ? cancelErrorId
                                    : undefined
                                }
                                value={cancelReason}
                                onChange={(event) => {
                                  setCancelReason(event.target.value);
                                  if (cancelValidationError) {
                                    setCancelValidationError(null);
                                  }
                                  if (
                                    actionAlert?.retryAction?.kind === "cancel"
                                  ) {
                                    setActionAlert(null);
                                  }
                                }}
                                disabled={isBusy}
                                placeholder="Explain why you need to cancel this confirmed stay (e.g., urgent property repair)."
                                className="w-full rounded-xl border border-border bg-surface-elevated px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
                              />
                              {cancelValidationError ? (
                                <p
                                  id={cancelErrorId}
                                  role="alert"
                                  className="text-xs font-medium text-danger"
                                >
                                  {cancelValidationError}
                                </p>
                              ) : null}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="submit"
                                disabled={!isHydrated || isBusy}
                                className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-danger-surface px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-border/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isBusy ? "cursor-not-allowed opacity-60" : ""}`}
                              >
                                {isCancellingThis
                                  ? "Cancelling..."
                                  : "Confirm cancellation"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleKeepConfirmedBooking(booking.id);
                                }}
                                disabled={!isHydrated || isBusy}
                                className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isBusy ? "cursor-not-allowed opacity-60" : ""}`}
                              >
                                Keep booking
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
