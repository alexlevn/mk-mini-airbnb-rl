import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { HostBookingsWorkspace } from "@/features/host-bookings";
import { fetchHostBookings } from "@/lib/api/bookings";
import { resolveApiBaseUrl } from "@/lib/api/health";
import {
  getServerAuthSession,
  getServerSessionCookieHeader,
} from "@/lib/auth-session";
import type { HostBookingDetail } from "@/types/api";

// Read runtime API_BASE_URL and session cookie per request without caching across users.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Host Bookings | Mini-airbnb",
  description:
    "Review incoming Mini-airbnb booking requests, confirm stays, and manage overlapping dates.",
};

const HOST_BOOKINGS_LOAD_ERROR_MESSAGE =
  "Unable to load booking requests from the local Mini-airbnb API. Check that the server is running and try again.";

interface HostBookingsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function getFirstParam(
  value: string | string[] | undefined,
): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.find((entry) => entry.trim().length > 0);
  }
  return undefined;
}

export default async function HostBookingsPage({
  searchParams,
}: HostBookingsPageProps) {
  const resolvedSearchParams = await searchParams;
  const rawBookingParam = getFirstParam(resolvedSearchParams.booking)?.trim();
  const highlightedBookingId =
    rawBookingParam && rawBookingParam.length > 0 ? rawBookingParam : null;

  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );
  let session = await getServerAuthSession(apiBaseUrl);

  let initialBookings: HostBookingDetail[] = [];
  let initialError: string | null = null;

  if (session.status === "authenticated") {
    // Read cookies outside try/catch so Next.js dynamic bail-out signals propagate.
    const cookieHeader = await getServerSessionCookieHeader();

    if (!cookieHeader) {
      session = { status: "unauthenticated" };
    } else {
      try {
        const bookingsResult = await fetchHostBookings(undefined, {
          baseUrl: apiBaseUrl,
          headers: {
            Cookie: cookieHeader,
          },
          signal: AbortSignal.timeout(5_000),
        });

        if (bookingsResult.ok) {
          initialBookings = bookingsResult.data.bookings;
        } else if (
          bookingsResult.kind === "api" &&
          bookingsResult.status === 401
        ) {
          session = { status: "unauthenticated" };
        } else {
          initialError = bookingsResult.message;
        }
      } catch {
        initialError = HOST_BOOKINGS_LOAD_ERROR_MESSAGE;
      }
    }
  }

  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader apiBaseUrl={apiBaseUrl} initialSession={session} />

      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
        <section className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">
              Host Bookings
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              Booking Requests
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
              Review guest requests across your listings, confirm stays, or
              decline unavailable dates.
            </p>
          </div>

          <Link
            href="/host"
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Back to Host Hub
          </Link>
        </section>

        {session.status === "unauthenticated" ? (
          <section
            aria-labelledby="host-bookings-signin-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
          >
            <h2
              id="host-bookings-signin-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              Sign in to manage booking requests
            </h2>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
              Sign in or create an account to review and respond to guest
              booking requests for your listings.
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
            aria-labelledby="host-bookings-error-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-5 sm:p-6"
          >
            <h2
              id="host-bookings-error-heading"
              className="text-base font-semibold text-danger sm:text-lg"
            >
              Unable to load booking requests
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-danger">
              {session.message}
            </p>
            <form method="get" action="/host/bookings" className="mt-4">
              {highlightedBookingId ? (
                <input
                  type="hidden"
                  name="booking"
                  value={highlightedBookingId}
                />
              ) : null}
              <button
                type="submit"
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Retry
              </button>
            </form>
          </section>
        ) : (
          <HostBookingsWorkspace
            apiBaseUrl={apiBaseUrl}
            initialBookings={initialBookings}
            initialError={initialError}
            highlightedBookingId={highlightedBookingId}
          />
        )}
      </main>
    </div>
  );
}
