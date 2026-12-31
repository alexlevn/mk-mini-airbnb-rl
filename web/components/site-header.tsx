"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { fetchCurrentUser, logoutUser } from "@/lib/api/auth";
import { isAbortError } from "@/lib/api/health";
import {
  NOTIFICATION_POLL_INTERVAL_MS,
  NOTIFICATIONS_UPDATED_EVENT,
  fetchUnreadNotificationCount,
  formatNotificationBadgeCount,
  type NotificationsUpdatedEventDetail,
} from "@/lib/api/notifications";
import { updateActiveMode } from "@/lib/api/profile";
import type { ServerAuthSession } from "@/lib/auth-session";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { UserActiveMode } from "@/types/api";

interface SiteHeaderProps {
  apiBaseUrl: string;
  initialSession: ServerAuthSession;
}

interface HeaderError {
  kind: "network" | "api";
  message: string;
}

interface ModeSwitchError extends HeaderError {
  targetMode: UserActiveMode;
}

interface SessionOverride {
  base: ServerAuthSession;
  session: ServerAuthSession;
}

interface UnreadNotificationState {
  userId: string;
  count: number;
}

interface PrimaryNavItem {
  readonly href: string;
  readonly label: string;
}

const GUEST_NAV_ITEMS: readonly PrimaryNavItem[] = [
  { href: "/", label: "Explore" },
  { href: "/wishlist", label: "Wishlist" },
  { href: "/trips", label: "Trips" },
  { href: "/inbox", label: "Inbox" },
  { href: "/notifications", label: "Notifications" },
  { href: "/profile", label: "Profile" },
];

const HOST_NAV_ITEMS: readonly PrimaryNavItem[] = [
  { href: "/host", label: "Host Hub" },
  { href: "/host/bookings", label: "Bookings" },
  { href: "/host/reviews", label: "Reviews" },
  { href: "/inbox", label: "Inbox" },
  { href: "/notifications", label: "Notifications" },
  { href: "/profile", label: "Profile" },
];

function isNavItemActive(pathname: string, href: string): boolean {
  if (href === "/") {
    return pathname === "/";
  }
  if (href === "/host") {
    return (
      pathname === "/host" ||
      pathname === "/host/listings" ||
      pathname.startsWith("/host/listings/")
    );
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader({ apiBaseUrl, initialSession }: SiteHeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const isHydrated = useHydrated();
  const [sessionOverride, setSessionOverride] =
    useState<SessionOverride | null>(null);
  const [unreadState, setUnreadState] =
    useState<UnreadNotificationState | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isSwitchingMode, setIsSwitchingMode] = useState(false);
  const [isRetryingSession, setIsRetryingSession] = useState(false);
  const [signOutError, setSignOutError] = useState<HeaderError | null>(null);
  const [modeSwitchError, setModeSwitchError] =
    useState<ModeSwitchError | null>(null);

  // Derive active session from latest server prop unless overridden for the current prop identity.
  const session =
    sessionOverride && sessionOverride.base === initialSession
      ? sessionOverride.session
      : initialSession;
  const authenticatedUserId =
    session.status === "authenticated" ? session.user.id : null;
  const unreadNotificationCount =
    authenticatedUserId !== null && unreadState?.userId === authenticatedUserId
      ? unreadState.count
      : 0;
  const notificationBadge = formatNotificationBadgeCount(
    unreadNotificationCount,
  );

  // Ref locks block same-render double clicks; state only drives disabled UI.
  const signOutLockRef = useRef(false);
  const modeSwitchLockRef = useRef(false);
  const retrySessionLockRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const brandLinkRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (authenticatedUserId === null) {
      return;
    }

    let active = true;
    let stopped = false;
    let pollSeq = 0;
    let inFlight = false;
    let pollAbortController: AbortController | null = null;
    let intervalId: number | null = null;

    const stopPolling = () => {
      stopped = true;
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
      pollAbortController?.abort();
      pollAbortController = null;
      inFlight = false;
    };

    const loadUnreadCount = async (force: boolean) => {
      if (!active || stopped) {
        return;
      }
      if (inFlight) {
        if (!force) {
          return;
        }
        pollAbortController?.abort();
      }

      inFlight = true;
      const controller = new AbortController();
      pollAbortController = controller;
      const seq = ++pollSeq;

      try {
        const result = await fetchUnreadNotificationCount({
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        });

        if (!active || stopped || seq !== pollSeq) {
          return;
        }

        if (result.ok) {
          setUnreadState({
            userId: authenticatedUserId,
            count: result.data.unread_count,
          });
          return;
        }

        if (result.kind === "api" && result.status === 401) {
          stopPolling();
          setUnreadState({
            userId: authenticatedUserId,
            count: 0,
          });
        }
      } catch (error) {
        if (!isAbortError(error, controller.signal)) {
          // Keep the last known unread badge during transient background network failures.
        }
      } finally {
        if (seq === pollSeq) {
          inFlight = false;
          pollAbortController = null;
        }
      }
    };

    const handleNotificationsUpdated = (event: Event) => {
      if (!active || stopped) {
        return;
      }
      const customEvent = event as CustomEvent<NotificationsUpdatedEventDetail>;
      const nextCount = customEvent.detail?.unreadCount;
      if (typeof nextCount !== "number" || !Number.isFinite(nextCount)) {
        return;
      }

      const normalizedCount = nextCount > 0 ? Math.floor(nextCount) : 0;
      // Drop any older in-flight poll so it cannot overwrite the freshly synced badge count.
      pollSeq += 1;
      pollAbortController?.abort();
      pollAbortController = null;
      inFlight = false;
      setUnreadState({
        userId: authenticatedUserId,
        count: normalizedCount,
      });
    };

    window.addEventListener(
      NOTIFICATIONS_UPDATED_EVENT,
      handleNotificationsUpdated,
    );
    void loadUnreadCount(true);
    intervalId = window.setInterval(() => {
      void loadUnreadCount(false);
    }, NOTIFICATION_POLL_INTERVAL_MS);

    return () => {
      active = false;
      pollSeq += 1;
      stopPolling();
      window.removeEventListener(
        NOTIFICATIONS_UPDATED_EVENT,
        handleNotificationsUpdated,
      );
    };
  }, [apiBaseUrl, authenticatedUserId, pathname]);

  const handleSignOut = useCallback(async () => {
    if (signOutLockRef.current) {
      return;
    }

    signOutLockRef.current = true;
    setIsSigningOut(true);
    setSignOutError(null);
    setModeSwitchError(null);

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await logoutUser({
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (result.ok || (result.kind === "api" && result.status === 401)) {
        setSessionOverride({
          base: initialSession,
          session: { status: "unauthenticated" },
        });
        setSignOutError(null);
        setModeSwitchError(null);
        router.refresh();
        // Move focus explicitly when the Sign out button unmounts so keyboard focus does not drop to body.
        brandLinkRef.current?.focus();
        return;
      }

      setSignOutError({
        kind: result.kind,
        message: result.message,
      });
    } catch (error) {
      if (!isAbortError(error, controller.signal)) {
        setSignOutError({
          kind: "network",
          message:
            "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
        });
      }
    } finally {
      signOutLockRef.current = false;
      setIsSigningOut(false);
    }
  }, [apiBaseUrl, initialSession, router]);

  const handleModeSwitch = useCallback(
    async (targetMode: UserActiveMode) => {
      if (modeSwitchLockRef.current || signOutLockRef.current) {
        return;
      }

      modeSwitchLockRef.current = true;
      setIsSwitchingMode(true);
      setModeSwitchError(null);
      setSignOutError(null);

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const result = await updateActiveMode(
          { active_mode: targetMode },
          {
            baseUrl: apiBaseUrl,
            signal: controller.signal,
          },
        );

        if (result.ok) {
          setSessionOverride({
            base: initialSession,
            session: { status: "authenticated", user: result.data.user },
          });
          setModeSwitchError(null);

          if (
            result.data.user.active_mode === "guest" &&
            (pathname === "/host" || pathname.startsWith("/host/"))
          ) {
            router.push("/");
          } else {
            router.refresh();
          }
          return;
        }

        if (result.kind === "api" && result.status === 401) {
          setSessionOverride({
            base: initialSession,
            session: { status: "unauthenticated" },
          });
          setModeSwitchError(null);
          router.refresh();
          brandLinkRef.current?.focus();
          return;
        }

        setModeSwitchError({
          kind: result.kind,
          message: result.message,
          targetMode,
        });
      } catch (error) {
        if (!isAbortError(error, controller.signal)) {
          setModeSwitchError({
            kind: "network",
            message:
              "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
            targetMode,
          });
        }
      } finally {
        modeSwitchLockRef.current = false;
        setIsSwitchingMode(false);
      }
    },
    [apiBaseUrl, initialSession, pathname, router],
  );

  const handleRetrySession = useCallback(async () => {
    if (retrySessionLockRef.current) {
      return;
    }

    retrySessionLockRef.current = true;
    setIsRetryingSession(true);

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await fetchCurrentUser({
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (result.ok) {
        setSessionOverride({
          base: initialSession,
          session: { status: "authenticated", user: result.data.user },
        });
        router.refresh();
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        setSessionOverride({
          base: initialSession,
          session: { status: "unauthenticated" },
        });
        router.refresh();
        return;
      }

      setSessionOverride({
        base: initialSession,
        session: { status: "error", message: result.message },
      });
    } catch (error) {
      if (!isAbortError(error, controller.signal)) {
        setSessionOverride({
          base: initialSession,
          session: {
            status: "error",
            message:
              "Unable to reach the local Mini-airbnb API. Check that the server is running and try again.",
          },
        });
      }
    } finally {
      retrySessionLockRef.current = false;
      setIsRetryingSession(false);
    }
  }, [apiBaseUrl, initialSession, router]);

  const activeMode =
    session.status === "authenticated" ? session.user.active_mode : null;
  const modeLabel =
    activeMode === "host" ? "Host" : activeMode === "guest" ? "Guest" : null;
  const nextMode: UserActiveMode = activeMode === "host" ? "guest" : "host";
  const navItems = activeMode === "host" ? HOST_NAV_ITEMS : GUEST_NAV_ITEMS;

  return (
    <header className="border-b border-border bg-surface-elevated">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
        <Link
          ref={brandLinkRef}
          href="/"
          className="inline-flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl pr-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
            >
              <path d="M3 10.5 12 3l9 7.5" />
              <path d="M5.5 9.5V20h13V9.5" />
              <path d="M9.5 20v-5.5h5V20" />
            </svg>
          </span>
          <span className="truncate text-lg font-semibold tracking-tight text-ink">
            Mini-airbnb
          </span>
        </Link>

        <nav
          aria-label="Account navigation"
          className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3"
        >
          {session.status === "authenticated" ? (
            <>
              <div className="flex min-w-0 items-center gap-2.5">
                <UserAvatar
                  fullName={session.user.full_name}
                  avatarUrl={session.user.avatar_url}
                  apiBaseUrl={apiBaseUrl}
                  size="sm"
                />
                <div className="min-w-0 text-left">
                  <p className="max-w-32 truncate text-sm font-semibold text-ink sm:max-w-44">
                    {session.user.full_name}
                  </p>
                  <p className="max-w-32 truncate text-xs text-ink-muted sm:max-w-44">
                    {session.user.email}
                  </p>
                </div>
                <span className="shrink-0 rounded-full border border-border bg-surface-subtle px-2.5 py-1 text-xs font-semibold text-ink">
                  {modeLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  void handleSignOut();
                }}
                disabled={!isHydrated || isSigningOut}
                className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSigningOut ? "cursor-not-allowed opacity-60" : ""}`}
              >
                {isSigningOut ? "Signing out..." : "Sign out"}
              </button>
            </>
          ) : (
            <>
              <Link
                href="/auth/login"
                className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Sign in
              </Link>
              <Link
                href="/auth/register"
                className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-accent px-3.5 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Create account
              </Link>
            </>
          )}
        </nav>
      </div>

      {session.status === "authenticated" ? (
        <div className="border-t border-border bg-surface">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
            <nav
              aria-label="Primary navigation"
              className="flex min-w-0 flex-wrap items-center gap-1.5"
            >
              {navItems.map((item) => {
                const active = isNavItemActive(pathname, item.href);
                const isNotificationsItem = item.href === "/notifications";
                const notificationsAriaLabel = isNotificationsItem
                  ? unreadNotificationCount > 0
                    ? `Notifications, ${unreadNotificationCount} unread`
                    : "Notifications"
                  : undefined;

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    aria-label={notificationsAriaLabel}
                    className={
                      active
                        ? "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-accent shadow-2xs ring-1 ring-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        : "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    }
                  >
                    <span>{item.label}</span>
                    {isNotificationsItem && notificationBadge ? (
                      <span
                        data-testid="notifications-unread-badge"
                        aria-hidden="true"
                        className="inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 py-0.5 text-xs font-semibold leading-none text-accent-ink"
                      >
                        {notificationBadge}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={() => {
                void handleModeSwitch(nextMode);
              }}
              disabled={!isHydrated || isSwitchingMode || isSigningOut}
              className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSwitchingMode || isSigningOut ? "cursor-not-allowed opacity-60" : ""}`}
            >
              {isSwitchingMode
                ? "Switching..."
                : activeMode === "host"
                  ? "Switch to Guest"
                  : "Switch to Host"}
            </button>
          </div>
        </div>
      ) : null}

      {session.status === "authenticated" && modeSwitchError ? (
        <div className="border-t border-danger-border bg-danger-surface">
          <div
            role="alert"
            className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-danger sm:px-6"
          >
            <p className="min-w-0 flex-1 leading-relaxed">
              {modeSwitchError.message}
            </p>
            <button
              type="button"
              onClick={() => {
                void handleModeSwitch(modeSwitchError.targetMode);
              }}
              disabled={isSwitchingMode}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              Retry
            </button>
          </div>
        </div>
      ) : null}

      {session.status === "authenticated" && signOutError ? (
        <div className="border-t border-danger-border bg-danger-surface">
          <div
            role="alert"
            className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-danger sm:px-6"
          >
            <p className="min-w-0 flex-1 leading-relaxed">
              {signOutError.message}
            </p>
            <button
              type="button"
              onClick={() => {
                void handleSignOut();
              }}
              disabled={isSigningOut}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              Retry
            </button>
          </div>
        </div>
      ) : null}

      {session.status === "error" ? (
        <div className="border-t border-danger-border bg-danger-surface">
          <div
            role="alert"
            className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-danger sm:px-6"
          >
            <p className="min-w-0 flex-1 leading-relaxed">{session.message}</p>
            <button
              type="button"
              onClick={() => {
                void handleRetrySession();
              }}
              disabled={!isHydrated || isRetryingSession}
              className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRetryingSession ? "cursor-not-allowed opacity-60" : ""}`}
            >
              {isRetryingSession ? "Checking..." : "Retry"}
            </button>
          </div>
        </div>
      ) : null}
    </header>
  );
}
