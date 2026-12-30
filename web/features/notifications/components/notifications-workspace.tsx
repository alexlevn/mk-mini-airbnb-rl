"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatUtcDateTime } from "@/lib/api/bookings";
import { isAbortError } from "@/lib/api/health";
import {
  NOTIFICATION_POLL_INTERVAL_MS,
  NOTIFICATION_TYPE_LABELS,
  dispatchNotificationsUpdated,
  fetchNotifications,
  getNotificationTargetHref,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/api/notifications";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type {
  NotificationItem,
  NotificationReferenceType,
  NotificationType,
} from "@/types/api";

interface NotificationsWorkspaceProps {
  apiBaseUrl: string;
  initialNotifications: NotificationItem[];
  initialUnreadCount: number;
  initialError: string | null;
}

type NotificationFilter = "all" | "unread";

interface NotificationsOverride {
  baseNotifications: NotificationItem[];
  baseUnreadCount: number;
  baseError: string | null;
  notifications: NotificationItem[];
  unreadCount: number;
  error: string | null;
  hasLoaded: boolean;
}

type RetryableNotificationAction =
  | { kind: "mark_read"; notification: NotificationItem }
  | { kind: "open"; notification: NotificationItem }
  | { kind: "mark_all" };

interface ActionErrorState {
  title: string;
  message: string;
  retryAction: RetryableNotificationAction;
}

const NOTIFICATIONS_LOAD_ERROR_MESSAGE =
  "Unable to load your notifications from the local Mini-airbnb API. Check that the server is running and try again.";

const ACTION_NETWORK_ERROR_MESSAGE =
  "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.";

const TYPE_BADGE_CLASSES: Readonly<Record<NotificationType, string>> = {
  booking_requested: "border-warning-border bg-warning-surface text-warning",
  booking_confirmed: "border-success-border bg-success-surface text-success",
  booking_declined: "border-danger-border bg-danger-surface text-danger",
  booking_cancelled: "border-danger-border bg-danger-surface text-danger",
  booking_expired: "border-border bg-surface-subtle text-ink-muted",
  booking_completed: "border-border bg-surface-subtle text-ink",
  new_message: "border-border bg-surface-subtle text-ink",
  new_review: "border-success-border bg-success-surface text-success",
};

function safeFormatUtcDateTime(isoTimestamp: string): string {
  try {
    return formatUtcDateTime(isoTimestamp);
  } catch {
    return isoTimestamp;
  }
}

function getNotificationActionLabel(
  referenceType: NotificationReferenceType,
): string {
  switch (referenceType) {
    case "booking":
      return "Open booking";
    case "conversation":
      return "Open conversation";
    case "listing":
      return "Open listing";
  }
}

function formatUnreadSummary(unreadCount: number): string {
  if (unreadCount === 0) {
    return "All caught up";
  }
  return unreadCount === 1 ? "1 unread notification" : `${unreadCount} unread notifications`;
}

export function NotificationsWorkspace({
  apiBaseUrl,
  initialNotifications,
  initialUnreadCount,
  initialError,
}: NotificationsWorkspaceProps) {
  const router = useRouter();
  const isHydrated = useHydrated();
  const [override, setOverride] = useState<NotificationsOverride | null>(null);
  const [activeFilter, setActiveFilter] = useState<NotificationFilter>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [markingIds, setMarkingIds] = useState<Readonly<Record<string, true>>>(
    {},
  );
  const [openingIds, setOpeningIds] = useState<Readonly<Record<string, true>>>(
    {},
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusFocusCount, setStatusFocusCount] = useState(0);
  const [actionError, setActionError] = useState<ActionErrorState | null>(null);
  const [alertFocusCount, setAlertFocusCount] = useState(0);

  // Ref locks prevent same-render double clicks and overlapping polls; sequences drop stale replies.
  const mountedRef = useRef(false);
  const pollInFlightRef = useRef(false);
  const manualRefreshLockRef = useRef(false);
  const manualSeqRef = useRef(0);
  const pollSeqRef = useRef(0);
  const pollAbortRef = useRef<AbortController | null>(null);
  const markAllLockRef = useRef(false);
  const itemActionLocksRef = useRef<Set<string>>(new Set());
  const actionAbortControllersRef = useRef<Set<AbortController>>(new Set());
  const statusBannerRef = useRef<HTMLDivElement | null>(null);
  const alertBannerRef = useRef<HTMLDivElement | null>(null);
  const openButtonRefs = useRef<Map<string, HTMLButtonElement | null>>(
    new Map(),
  );

  const hasMatchingOverride =
    override !== null &&
    override.baseNotifications === initialNotifications &&
    override.baseUnreadCount === initialUnreadCount &&
    override.baseError === initialError;

  const notifications = hasMatchingOverride
    ? override.notifications
    : initialNotifications;
  const unreadCount = hasMatchingOverride
    ? override.unreadCount
    : initialUnreadCount;
  const loadError = hasMatchingOverride ? override.error : initialError;
  const hasLoadedData = hasMatchingOverride
    ? override.hasLoaded
    : initialError === null;

  const visibleNotifications = useMemo(
    () =>
      activeFilter === "unread"
        ? notifications.filter((item) => item.read_at === null)
        : notifications,
    [activeFilter, notifications],
  );

  const invalidateBackgroundPoll = useCallback(() => {
    pollSeqRef.current += 1;
    pollAbortRef.current?.abort();
    pollAbortRef.current = null;
    pollInFlightRef.current = false;
    manualRefreshLockRef.current = false;
    if (mountedRef.current) {
      setIsRefreshing(false);
    }
  }, []);

  const showActionError = useCallback((nextError: ActionErrorState) => {
    setActionError(nextError);
    setAlertFocusCount((count) => count + 1);
  }, []);

  const announceStatus = useCallback((message: string, moveFocus: boolean) => {
    setStatusMessage(message);
    if (moveFocus) {
      setStatusFocusCount((count) => count + 1);
    }
  }, []);

  const loadNotifications = useCallback(
    async (source: "poll" | "manual") => {
      if (source === "poll") {
        // Avoid racing with an active poll or mark-read/mark-all mutation.
        if (
          pollInFlightRef.current ||
          markAllLockRef.current ||
          itemActionLocksRef.current.size > 0
        ) {
          return;
        }
      } else {
        if (manualRefreshLockRef.current) {
          return;
        }
        // Cancel any in-flight background poll so manual refresh/retry responds immediately.
        pollAbortRef.current?.abort();
        manualRefreshLockRef.current = true;
        setIsRefreshing(true);
      }

      pollInFlightRef.current = true;
      const controller = new AbortController();
      pollAbortRef.current = controller;
      const seq = ++pollSeqRef.current;
      if (source === "manual") {
        manualSeqRef.current = seq;
      }

      const preserveListWithError = (message: string) => {
        setOverride((prev) => {
          const matchesPrev =
            prev !== null &&
            prev.baseNotifications === initialNotifications &&
            prev.baseUnreadCount === initialUnreadCount &&
            prev.baseError === initialError;
          return {
            baseNotifications: initialNotifications,
            baseUnreadCount: initialUnreadCount,
            baseError: initialError,
            notifications: matchesPrev
              ? prev.notifications
              : initialNotifications,
            unreadCount: matchesPrev ? prev.unreadCount : initialUnreadCount,
            error: message,
            hasLoaded: matchesPrev ? prev.hasLoaded : initialError === null,
          };
        });
      };

      try {
        const result = await fetchNotifications({
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        });

        if (!mountedRef.current || seq !== pollSeqRef.current) {
          return;
        }

        if (result.ok) {
          setOverride({
            baseNotifications: initialNotifications,
            baseUnreadCount: initialUnreadCount,
            baseError: initialError,
            notifications: result.data.notifications,
            unreadCount: result.data.unread_count,
            error: null,
            hasLoaded: true,
          });
          if (source === "manual") {
            setActionError(null);
          }
          dispatchNotificationsUpdated(result.data.unread_count);
          return;
        }

        if (result.kind === "api" && result.status === 401) {
          router.refresh();
          return;
        }

        preserveListWithError(result.message);
      } catch (error) {
        if (
          !mountedRef.current ||
          isAbortError(error, controller.signal) ||
          seq !== pollSeqRef.current
        ) {
          return;
        }

        preserveListWithError(NOTIFICATIONS_LOAD_ERROR_MESSAGE);
      } finally {
        if (seq === pollSeqRef.current) {
          pollInFlightRef.current = false;
          pollAbortRef.current = null;
        }
        if (
          source === "manual" &&
          manualSeqRef.current === seq &&
          mountedRef.current
        ) {
          manualRefreshLockRef.current = false;
          setIsRefreshing(false);
        }
      }
    },
    [
      apiBaseUrl,
      initialError,
      initialNotifications,
      initialUnreadCount,
      router,
    ],
  );

  useEffect(() => {
    mountedRef.current = true;
    const actionAbortControllers = actionAbortControllersRef.current;
    const itemActionLocks = itemActionLocksRef.current;

    return () => {
      mountedRef.current = false;
      pollSeqRef.current += 1;
      pollAbortRef.current?.abort();
      pollAbortRef.current = null;
      pollInFlightRef.current = false;
      manualRefreshLockRef.current = false;
      markAllLockRef.current = false;
      itemActionLocks.clear();
      for (const controller of actionAbortControllers) {
        controller.abort();
      }
      actionAbortControllers.clear();
    };
  }, []);

  useEffect(() => {
    if (hasLoadedData) {
      dispatchNotificationsUpdated(unreadCount);
    }
  }, [hasLoadedData, unreadCount]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void loadNotifications("poll");
    }, NOTIFICATION_POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [loadNotifications]);

  useEffect(() => {
    if (statusFocusCount > 0) {
      statusBannerRef.current?.focus();
    }
  }, [statusFocusCount]);

  useEffect(() => {
    if (alertFocusCount > 0) {
      alertBannerRef.current?.focus();
    }
  }, [alertFocusCount]);

  const applyReadNotification = useCallback(
    (updatedItem: NotificationItem, nextUnreadCount: number) => {
      setOverride((prev) => {
        const matchesPrev =
          prev !== null &&
          prev.baseNotifications === initialNotifications &&
          prev.baseUnreadCount === initialUnreadCount &&
          prev.baseError === initialError;
        const currentList = matchesPrev
          ? prev.notifications
          : initialNotifications;
        const nextList = currentList.map((entry) =>
          entry.id === updatedItem.id ? updatedItem : entry,
        );

        return {
          baseNotifications: initialNotifications,
          baseUnreadCount: initialUnreadCount,
          baseError: initialError,
          notifications: nextList,
          unreadCount: nextUnreadCount,
          error: matchesPrev ? prev.error : initialError,
          hasLoaded: true,
        };
      });
      dispatchNotificationsUpdated(nextUnreadCount);
    },
    [initialError, initialNotifications, initialUnreadCount],
  );

  const handleMarkNotificationRead = useCallback(
    async (notification: NotificationItem) => {
      if (
        notification.read_at !== null ||
        markAllLockRef.current ||
        itemActionLocksRef.current.has(notification.id)
      ) {
        return;
      }

      itemActionLocksRef.current.add(notification.id);
      setMarkingIds((prev) => ({ ...prev, [notification.id]: true }));
      setActionError(null);
      setStatusMessage(null);
      invalidateBackgroundPoll();

      const controller = new AbortController();
      actionAbortControllersRef.current.add(controller);

      try {
        const result = await markNotificationRead(notification.id, {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        });

        if (!mountedRef.current) {
          return;
        }

        if (result.ok) {
          invalidateBackgroundPoll();
          applyReadNotification(
            result.data.notification,
            result.data.unread_count,
          );
          if (activeFilter === "unread") {
            // Card unmounts from Unread list, so move focus explicitly to the status banner.
            announceStatus("Notification marked as read.", true);
          } else {
            announceStatus("Notification marked as read.", false);
            openButtonRefs.current.get(notification.id)?.focus();
          }
          return;
        }

        if (result.kind === "api" && result.status === 401) {
          router.refresh();
          return;
        }

        showActionError({
          title: "Unable to mark notification as read",
          message: result.message,
          retryAction: { kind: "mark_read", notification },
        });
      } catch (error) {
        if (!mountedRef.current || isAbortError(error, controller.signal)) {
          return;
        }

        showActionError({
          title: "Unable to mark notification as read",
          message: ACTION_NETWORK_ERROR_MESSAGE,
          retryAction: { kind: "mark_read", notification },
        });
      } finally {
        actionAbortControllersRef.current.delete(controller);
        itemActionLocksRef.current.delete(notification.id);
        if (mountedRef.current) {
          setMarkingIds((prev) => {
            if (!prev[notification.id]) {
              return prev;
            }
            const next = { ...prev };
            delete next[notification.id];
            return next;
          });
        }
      }
    },
    [
      activeFilter,
      announceStatus,
      apiBaseUrl,
      applyReadNotification,
      invalidateBackgroundPoll,
      router,
      showActionError,
    ],
  );

  const handleOpenNotification = useCallback(
    async (notification: NotificationItem) => {
      const targetHref = getNotificationTargetHref(notification);

      if (notification.read_at !== null) {
        router.push(targetHref);
        return;
      }

      if (
        markAllLockRef.current ||
        itemActionLocksRef.current.has(notification.id)
      ) {
        return;
      }

      itemActionLocksRef.current.add(notification.id);
      setOpeningIds((prev) => ({ ...prev, [notification.id]: true }));
      setActionError(null);
      setStatusMessage(null);
      invalidateBackgroundPoll();

      const controller = new AbortController();
      actionAbortControllersRef.current.add(controller);

      try {
        const result = await markNotificationRead(notification.id, {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        });

        if (!mountedRef.current) {
          return;
        }

        if (result.ok) {
          invalidateBackgroundPoll();
          applyReadNotification(
            result.data.notification,
            result.data.unread_count,
          );
          router.push(targetHref);
          return;
        }

        if (result.kind === "api" && result.status === 401) {
          router.refresh();
          return;
        }

        showActionError({
          title: "Unable to open notification",
          message: result.message,
          retryAction: { kind: "open", notification },
        });
      } catch (error) {
        if (!mountedRef.current || isAbortError(error, controller.signal)) {
          return;
        }

        showActionError({
          title: "Unable to open notification",
          message: ACTION_NETWORK_ERROR_MESSAGE,
          retryAction: { kind: "open", notification },
        });
      } finally {
        actionAbortControllersRef.current.delete(controller);
        itemActionLocksRef.current.delete(notification.id);
        if (mountedRef.current) {
          setOpeningIds((prev) => {
            if (!prev[notification.id]) {
              return prev;
            }
            const next = { ...prev };
            delete next[notification.id];
            return next;
          });
        }
      }
    },
    [
      apiBaseUrl,
      applyReadNotification,
      invalidateBackgroundPoll,
      router,
      showActionError,
    ],
  );

  const handleMarkAllRead = useCallback(async () => {
    // Wait for any in-flight per-item mark-read request so its older unread_count cannot overwrite 0.
    if (
      unreadCount === 0 ||
      markAllLockRef.current ||
      itemActionLocksRef.current.size > 0
    ) {
      return;
    }

    markAllLockRef.current = true;
    setIsMarkingAll(true);
    setActionError(null);
    setStatusMessage(null);
    invalidateBackgroundPoll();

    const controller = new AbortController();
    actionAbortControllersRef.current.add(controller);

    try {
      const result = await markAllNotificationsRead({
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (!mountedRef.current) {
        return;
      }

      if (result.ok) {
        invalidateBackgroundPoll();
        setOverride((prev) => {
          const matchesPrev =
            prev !== null &&
            prev.baseNotifications === initialNotifications &&
            prev.baseUnreadCount === initialUnreadCount &&
            prev.baseError === initialError;
          const currentList = matchesPrev
            ? prev.notifications
            : initialNotifications;
          const nextList = currentList.map((entry) =>
            entry.read_at === null
              ? { ...entry, read_at: result.data.read_at }
              : entry,
          );

          return {
            baseNotifications: initialNotifications,
            baseUnreadCount: initialUnreadCount,
            baseError: initialError,
            notifications: nextList,
            unreadCount: result.data.unread_count,
            error: null,
            hasLoaded: true,
          };
        });
        dispatchNotificationsUpdated(result.data.unread_count);
        announceStatus("All notifications marked as read.", true);
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      showActionError({
        title: "Unable to mark all notifications as read",
        message: result.message,
        retryAction: { kind: "mark_all" },
      });
    } catch (error) {
      if (!mountedRef.current || isAbortError(error, controller.signal)) {
        return;
      }

      showActionError({
        title: "Unable to mark all notifications as read",
        message: ACTION_NETWORK_ERROR_MESSAGE,
        retryAction: { kind: "mark_all" },
      });
    } finally {
      actionAbortControllersRef.current.delete(controller);
      markAllLockRef.current = false;
      if (mountedRef.current) {
        setIsMarkingAll(false);
      }
    }
  }, [
    announceStatus,
    apiBaseUrl,
    initialError,
    initialNotifications,
    initialUnreadCount,
    invalidateBackgroundPoll,
    router,
    showActionError,
    unreadCount,
  ]);

  const filterTabs: readonly {
    id: NotificationFilter;
    label: string;
    count: number;
  }[] = [
    { id: "all", label: "All", count: notifications.length },
    { id: "unread", label: "Unread", count: unreadCount },
  ];

  const isAnyItemBusy =
    Object.keys(markingIds).length > 0 || Object.keys(openingIds).length > 0;

  return (
    <section aria-label="Your notifications" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-ink-muted">
          <span className="font-semibold text-ink">
            {formatUnreadSummary(unreadCount)}
          </span>
          {unreadCount > 0 ? (
            <span className="inline-flex items-center rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
              {unreadCount} unread
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void handleMarkAllRead();
            }}
            disabled={
              !isHydrated ||
              unreadCount === 0 ||
              isMarkingAll ||
              isRefreshing ||
              isAnyItemBusy
            }
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${unreadCount === 0 || isMarkingAll || isRefreshing || isAnyItemBusy ? "cursor-not-allowed opacity-60" : ""}`}
          >
            {isMarkingAll ? "Marking..." : "Mark all as read"}
          </button>

          <button
            type="button"
            onClick={() => {
              void loadNotifications("manual");
            }}
            disabled={!isHydrated || isRefreshing || isMarkingAll || isAnyItemBusy}
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRefreshing || isMarkingAll || isAnyItemBusy ? "cursor-not-allowed opacity-60" : ""}`}
          >
            {isRefreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      <div
        role="group"
        aria-label="Filter notifications"
        className="flex min-w-0 flex-wrap items-center gap-2"
      >
        {filterTabs.map((tab) => {
          const isActive = activeFilter === tab.id;
          return (
            <button
              key={tab.id}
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

      {actionError ? (
        <div
          ref={alertBannerRef}
          tabIndex={-1}
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger-border bg-danger-surface p-4 text-sm text-danger focus:outline-none sm:p-5"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">{actionError.title}</p>
            <p className="leading-relaxed">{actionError.message}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              const retry = actionError.retryAction;
              if (retry.kind === "mark_all") {
                void handleMarkAllRead();
              } else if (retry.kind === "mark_read") {
                void handleMarkNotificationRead(retry.notification);
              } else {
                void handleOpenNotification(retry.notification);
              }
            }}
            disabled={!isHydrated || isMarkingAll || isAnyItemBusy}
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isMarkingAll || isAnyItemBusy ? "cursor-not-allowed opacity-60" : ""}`}
          >
            {isMarkingAll || isAnyItemBusy ? "Retrying..." : "Retry"}
          </button>
        </div>
      ) : null}

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger-border bg-danger-surface p-4 text-sm text-danger sm:p-5"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">Unable to load notifications</p>
            <p className="leading-relaxed">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadNotifications("manual");
            }}
            disabled={!isHydrated || isRefreshing || isMarkingAll}
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRefreshing || isMarkingAll ? "cursor-not-allowed opacity-60" : ""}`}
          >
            {isRefreshing ? "Retrying..." : "Retry"}
          </button>
        </div>
      ) : null}

      {!loadError && visibleNotifications.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-ink">
            {activeFilter === "unread"
              ? "No unread notifications"
              : "No notifications yet"}
          </h2>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
            {activeFilter === "unread"
              ? "You have read every notification in your inbox. Switch back to All to review earlier activity."
              : "When guests request a stay, hosts respond to bookings, or new messages arrive, your notifications will appear here."}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {activeFilter === "unread" ? (
              <button
                type="button"
                onClick={() => {
                  setActiveFilter("all");
                }}
                disabled={!isHydrated}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                View all notifications
              </button>
            ) : (
              <>
                <Link
                  href="/"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Explore stays
                </Link>
                <Link
                  href="/host"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Host Hub
                </Link>
              </>
            )}
          </div>
        </div>
      ) : null}

      {visibleNotifications.length > 0 ? (
        <ul className="space-y-4">
          {visibleNotifications.map((item) => {
            const isUnread = item.read_at === null;
            const isMarkingThis = Boolean(markingIds[item.id]);
            const isOpeningThis = Boolean(openingIds[item.id]);
            const isItemBusy = isMarkingAll || isMarkingThis || isOpeningThis;
            const typeLabel = NOTIFICATION_TYPE_LABELS[item.type];
            const typeBadgeClass = TYPE_BADGE_CLASSES[item.type];
            const actionLabel = getNotificationActionLabel(item.reference_type);

            return (
              <li key={item.id}>
                <article
                  aria-label={item.title}
                  data-notification-id={item.id}
                  data-unread={isUnread ? "true" : "false"}
                  className={
                    isUnread
                      ? "rounded-2xl border border-accent/40 bg-surface-elevated p-4 shadow-2xs sm:p-5"
                      : "rounded-2xl border border-border bg-surface-elevated p-4 shadow-2xs sm:p-5"
                  }
                >
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${typeBadgeClass}`}
                        >
                          {typeLabel}
                        </span>
                        {isUnread ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full bg-accent-ink"
                            />
                            Unread
                          </span>
                        ) : null}
                      </div>

                      <span className="shrink-0 text-xs text-ink-muted">
                        {safeFormatUtcDateTime(item.created_at)}
                      </span>
                    </div>

                    <div className="min-w-0 space-y-1">
                      <h2 className="break-words text-base font-semibold text-ink">
                        {item.title}
                      </h2>
                      <p className="break-words text-sm leading-relaxed text-ink-muted">
                        {item.body}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 border-t border-border pt-3">
                      <button
                        ref={(element) => {
                          if (element) {
                            openButtonRefs.current.set(item.id, element);
                          } else {
                            openButtonRefs.current.delete(item.id);
                          }
                        }}
                        type="button"
                        onClick={() => {
                          void handleOpenNotification(item);
                        }}
                        disabled={!isHydrated || isItemBusy}
                        className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isItemBusy ? "cursor-not-allowed opacity-60" : ""}`}
                      >
                        {isOpeningThis ? "Opening..." : actionLabel}
                      </button>

                      {isUnread ? (
                        <button
                          type="button"
                          onClick={() => {
                            void handleMarkNotificationRead(item);
                          }}
                          disabled={!isHydrated || isItemBusy}
                          className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isItemBusy ? "cursor-not-allowed opacity-60" : ""}`}
                        >
                          {isMarkingThis ? "Marking..." : "Mark read"}
                        </button>
                      ) : null}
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
