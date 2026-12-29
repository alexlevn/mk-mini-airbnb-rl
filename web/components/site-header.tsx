"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchCurrentUser, logoutUser } from "@/lib/api/auth";
import { isAbortError } from "@/lib/api/health";
import type { ServerAuthSession } from "@/lib/auth-session";

interface SiteHeaderProps {
  apiBaseUrl: string;
  initialSession: ServerAuthSession;
}

interface HeaderError {
  kind: "network" | "api";
  message: string;
}

interface SessionOverride {
  base: ServerAuthSession;
  session: ServerAuthSession;
}

export function SiteHeader({ apiBaseUrl, initialSession }: SiteHeaderProps) {
  const router = useRouter();
  const [sessionOverride, setSessionOverride] =
    useState<SessionOverride | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isRetryingSession, setIsRetryingSession] = useState(false);
  const [signOutError, setSignOutError] = useState<HeaderError | null>(null);

  // Derive active session from latest server prop unless overridden for the current prop identity.
  const session =
    sessionOverride && sessionOverride.base === initialSession
      ? sessionOverride.session
      : initialSession;

  // Ref locks block same-render double clicks; state only drives disabled UI.
  const signOutLockRef = useRef(false);
  const retrySessionLockRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const brandLinkRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleSignOut = useCallback(async () => {
    if (signOutLockRef.current) {
      return;
    }

    signOutLockRef.current = true;
    setIsSigningOut(true);
    setSignOutError(null);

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

  const modeLabel =
    session.status === "authenticated"
      ? session.user.active_mode === "host"
        ? "Host"
        : "Guest"
      : null;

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
              <div className="flex min-w-0 items-center gap-2">
                <div className="min-w-0 text-left sm:text-right">
                  <p className="max-w-40 truncate text-sm font-semibold text-ink sm:max-w-52">
                    {session.user.full_name}
                  </p>
                  <p className="max-w-40 truncate text-xs text-ink-muted sm:max-w-52">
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
                disabled={isSigningOut}
                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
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
              disabled={isRetryingSession}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isRetryingSession ? "Checking..." : "Retry"}
            </button>
          </div>
        </div>
      ) : null}
    </header>
  );
}
