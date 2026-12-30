import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { TripDetailWorkspace } from "@/features/trips";
import { fetchGuestBookingDetail } from "@/lib/api/bookings";
import { resolveApiBaseUrl } from "@/lib/api/health";
import {
  getServerAuthSession,
  getServerSessionCookieHeader,
} from "@/lib/auth-session";
import type { GuestBookingDetail } from "@/types/api";

// Read runtime API_BASE_URL, route params, query params, and session per request.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Trip Details | Mini-airbnb",
  description:
    "Review your Mini-airbnb booking status, locked-in USD price breakdown, and cancellation policy.",
};

interface TripDetailPageProps {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

type TripLoadState =
  | { status: "ready"; booking: GuestBookingDetail }
  | { status: "not_found" }
  | { status: "forbidden" }
  | { status: "error"; message: string };

const TRIP_DETAIL_ERROR_MESSAGE =
  "Unable to load this trip from the local Mini-airbnb API. Check that the server is running and try again.";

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

export default async function TripDetailPage({
  params,
  searchParams,
}: TripDetailPageProps) {
  const [{ id }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);
  const justCreated = getFirstParam(resolvedSearchParams.created) === "1";

  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );
  let session = await getServerAuthSession(apiBaseUrl);
  let loadState: TripLoadState | null = null;

  if (session.status === "authenticated") {
    // Read cookies outside try/catch so Next.js dynamic bail-out signals propagate.
    const cookieHeader = await getServerSessionCookieHeader();

    if (!cookieHeader) {
      session = { status: "unauthenticated" };
    } else {
      try {
        const result = await fetchGuestBookingDetail(id, {
          baseUrl: apiBaseUrl,
          headers: {
            Cookie: cookieHeader,
          },
          signal: AbortSignal.timeout(5_000),
        });

        if (result.ok) {
          loadState = {
            status: "ready",
            booking: result.data.booking,
          };
        } else if (result.kind === "api" && result.status === 401) {
          session = { status: "unauthenticated" };
        } else if (
          result.kind === "api" &&
          (result.status === 404 || result.status === 400)
        ) {
          loadState = { status: "not_found" };
        } else if (result.kind === "api" && result.status === 403) {
          loadState = { status: "forbidden" };
        } else {
          loadState = {
            status: "error",
            message: result.message,
          };
        }
      } catch {
        loadState = {
          status: "error",
          message: TRIP_DETAIL_ERROR_MESSAGE,
        };
      }
    }
  }

  const retryActionPath = `/trips/${encodeURIComponent(id)}`;

  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader apiBaseUrl={apiBaseUrl} initialSession={session} />

      <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        {session.status === "unauthenticated" ? (
          <section
            aria-labelledby="trip-detail-signin-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8"
          >
            <h1
              id="trip-detail-signin-heading"
              className="text-xl font-bold tracking-tight text-ink sm:text-2xl"
            >
              Sign in to view trip details
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
              Sign in or create an account to inspect your booking status,
              locked-in pricing, and host details.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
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
            aria-labelledby="trip-session-error-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-6 sm:p-8"
          >
            <h1
              id="trip-session-error-heading"
              className="text-xl font-bold tracking-tight text-danger sm:text-2xl"
            >
              Unable to load trip details
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-danger">
              {session.message}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <form method="get" action={retryActionPath}>
                {justCreated ? (
                  <input type="hidden" name="created" value="1" />
                ) : null}
                <button
                  type="submit"
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Retry
                </button>
              </form>
              <Link
                href="/trips"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Trips
              </Link>
            </div>
          </section>
        ) : loadState?.status === "not_found" ? (
          <section
            aria-labelledby="trip-not-found-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">
              Unavailable Trip
            </p>
            <h1
              id="trip-not-found-heading"
              className="mt-1 text-2xl font-bold tracking-tight text-ink"
            >
              Trip not found
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
              This booking does not exist or could not be found.
            </p>
            <div className="mt-5">
              <Link
                href="/trips"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Trips
              </Link>
            </div>
          </section>
        ) : loadState?.status === "forbidden" ? (
          <section
            aria-labelledby="trip-forbidden-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-danger">
              Private Booking
            </p>
            <h1
              id="trip-forbidden-heading"
              className="mt-1 text-2xl font-bold tracking-tight text-ink"
            >
              Access denied
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
              You do not have permission to view this trip. Only the guest who
              created the booking can inspect it here.
            </p>
            <div className="mt-5">
              <Link
                href="/trips"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Trips
              </Link>
            </div>
          </section>
        ) : loadState?.status === "ready" ? (
          <TripDetailWorkspace
            apiBaseUrl={apiBaseUrl}
            initialBooking={loadState.booking}
            justCreated={justCreated}
          />
        ) : (
          <section
            aria-labelledby="trip-load-error-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-6 sm:p-8"
          >
            <h1
              id="trip-load-error-heading"
              className="text-xl font-bold tracking-tight text-danger sm:text-2xl"
            >
              Unable to load trip details
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-danger">
              {loadState?.message ?? TRIP_DETAIL_ERROR_MESSAGE}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <form method="get" action={retryActionPath}>
                {justCreated ? (
                  <input type="hidden" name="created" value="1" />
                ) : null}
                <button
                  type="submit"
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Retry
                </button>
              </form>
              <Link
                href="/trips"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Trips
              </Link>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
