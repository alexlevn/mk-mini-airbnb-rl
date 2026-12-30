import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { NotificationsWorkspace } from "@/features/notifications";
import { resolveApiBaseUrl } from "@/lib/api/health";
import { fetchNotifications } from "@/lib/api/notifications";
import {
  getServerAuthSession,
  getServerSessionCookieHeader,
} from "@/lib/auth-session";
import type { NotificationItem } from "@/types/api";

// Read runtime API_BASE_URL and session cookie per request without caching across users.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Notifications | Mini-airbnb",
  description:
    "Track booking requests, stay updates, cancellations, and new messages in your Mini-airbnb notification center.",
};

const SERVER_FETCH_TIMEOUT_MS = 5_000;

const NOTIFICATIONS_LOAD_ERROR_MESSAGE =
  "Unable to load your notifications from the local Mini-airbnb API. Check that the server is running and try again.";

export default async function NotificationsPage() {
  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );
  let session = await getServerAuthSession(apiBaseUrl);

  let initialNotifications: NotificationItem[] = [];
  let initialUnreadCount = 0;
  let initialError: string | null = null;

  if (session.status === "authenticated") {
    // Read cookies outside try/catch so Next.js dynamic bail-out signals propagate.
    const cookieHeader = await getServerSessionCookieHeader();

    if (!cookieHeader) {
      session = { status: "unauthenticated" };
    } else {
      try {
        const result = await fetchNotifications({
          baseUrl: apiBaseUrl,
          headers: {
            Cookie: cookieHeader,
          },
          signal: AbortSignal.timeout(SERVER_FETCH_TIMEOUT_MS),
        });

        if (result.ok) {
          initialNotifications = result.data.notifications;
          initialUnreadCount = result.data.unread_count;
        } else if (result.kind === "api" && result.status === 401) {
          session = { status: "unauthenticated" };
        } else {
          initialError = result.message;
        }
      } catch {
        initialError = NOTIFICATIONS_LOAD_ERROR_MESSAGE;
      }
    }
  }

  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader apiBaseUrl={apiBaseUrl} initialSession={session} />

      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
        <section className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Activity
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Notifications
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
            Stay up to date on booking requests, confirmations, cancellations,
            and new messages across both Guest and Host activity.
          </p>
        </section>

        {session.status === "unauthenticated" ? (
          <section
            aria-labelledby="notifications-signin-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
          >
            <h2
              id="notifications-signin-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              Sign in to view your notifications
            </h2>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
              Sign in or create an account to receive booking updates and
              message alerts in your notification center.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Link
                href="/auth/login"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Sign in
              </Link>
              <Link
                href="/auth/register"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Create account
              </Link>
            </div>
          </section>
        ) : session.status === "error" ? (
          <section
            aria-labelledby="notifications-session-error-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-5 sm:p-6"
          >
            <h2
              id="notifications-session-error-heading"
              className="text-base font-semibold text-danger sm:text-lg"
            >
              Unable to load notifications
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-danger">
              {session.message}
            </p>
            <form method="get" action="/notifications" className="mt-4">
              <button
                type="submit"
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Retry
              </button>
            </form>
          </section>
        ) : (
          <NotificationsWorkspace
            apiBaseUrl={apiBaseUrl}
            initialNotifications={initialNotifications}
            initialUnreadCount={initialUnreadCount}
            initialError={initialError}
          />
        )}
      </main>
    </div>
  );
}
