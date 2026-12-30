import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { HostCalendarWorkspace } from "@/features/host-calendar";
import {
  fetchHostListingCalendar,
  getCurrentUtcMonth,
  isValidCalendarMonth,
} from "@/lib/api/calendar";
import { resolveApiBaseUrl } from "@/lib/api/health";
import { fetchHostListing } from "@/lib/api/listings";
import {
  getServerAuthSession,
  getServerSessionCookieHeader,
} from "@/lib/auth-session";
import type { HostCalendarMonthResponse, HostListing } from "@/types/api";

// Read runtime API_BASE_URL and session cookie per request without caching across users.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Listing Calendar | Mini-airbnb",
  description:
    "View monthly availability, block dates for maintenance or personal stays, and reopen nights for your Mini-airbnb listing.",
};

interface HostListingCalendarPageProps {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<{
    month?: string | string[];
  }>;
}

type CalendarPageLoadState =
  | {
      status: "ready";
      listing: HostListing;
      initialCalendar: HostCalendarMonthResponse | null;
      initialMonth: string;
      initialError: string | null;
    }
  | { status: "unauthenticated" }
  | { status: "forbidden" }
  | { status: "not_found" }
  | { status: "error"; message: string };

const LISTING_LOAD_ERROR_MESSAGE =
  "Unable to load this listing from the local Mini-airbnb API. Check that the server is running and try again.";

const CALENDAR_LOAD_ERROR_MESSAGE =
  "Unable to load this month's availability from the local Mini-airbnb API. Check that the server is running and try again.";

function resolveRequestedMonth(rawMonth: string | string[] | undefined): {
  month: string;
  explicitValidMonth: string | null;
} {
  const candidate = Array.isArray(rawMonth) ? rawMonth[0] : rawMonth;
  const trimmed = candidate?.trim();
  if (trimmed && isValidCalendarMonth(trimmed)) {
    return { month: trimmed, explicitValidMonth: trimmed };
  }
  return { month: getCurrentUtcMonth(), explicitValidMonth: null };
}

export default async function HostListingCalendarPage({
  params,
  searchParams,
}: HostListingCalendarPageProps) {
  const [{ id }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);
  const { month: requestedMonth, explicitValidMonth } = resolveRequestedMonth(
    resolvedSearchParams.month,
  );
  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );
  const session = await getServerAuthSession(apiBaseUrl);

  let loadState: CalendarPageLoadState;

  if (session.status === "unauthenticated") {
    loadState = { status: "unauthenticated" };
  } else if (session.status === "error") {
    loadState = { status: "error", message: session.message };
  } else {
    // Read cookies outside try/catch so Next.js dynamic bail-out signals propagate.
    const cookieHeader = await getServerSessionCookieHeader();

    if (!cookieHeader) {
      loadState = { status: "unauthenticated" };
    } else {
      const requestHeaders = { Cookie: cookieHeader };
      const [listingSettled, calendarSettled] = await Promise.allSettled([
        fetchHostListing(id, {
          baseUrl: apiBaseUrl,
          headers: requestHeaders,
          signal: AbortSignal.timeout(5_000),
        }),
        fetchHostListingCalendar(id, requestedMonth, {
          baseUrl: apiBaseUrl,
          headers: requestHeaders,
          signal: AbortSignal.timeout(5_000),
        }),
      ]);

      if (listingSettled.status === "rejected") {
        loadState = {
          status: "error",
          message: LISTING_LOAD_ERROR_MESSAGE,
        };
      } else {
        const listingResult = listingSettled.value;

        if (!listingResult.ok) {
          if (listingResult.kind === "api" && listingResult.status === 401) {
            loadState = { status: "unauthenticated" };
          } else if (
            listingResult.kind === "api" &&
            listingResult.status === 403
          ) {
            loadState = { status: "forbidden" };
          } else if (
            listingResult.kind === "api" &&
            (listingResult.status === 404 || listingResult.status === 400)
          ) {
            loadState = { status: "not_found" };
          } else {
            loadState = { status: "error", message: listingResult.message };
          }
        } else {
          const listing = listingResult.data.listing;

          if (calendarSettled.status === "rejected") {
            loadState = {
              status: "ready",
              listing,
              initialCalendar: null,
              initialMonth: requestedMonth,
              initialError: CALENDAR_LOAD_ERROR_MESSAGE,
            };
          } else {
            const calendarResult = calendarSettled.value;

            if (calendarResult.ok) {
              loadState = {
                status: "ready",
                listing,
                initialCalendar: calendarResult.data,
                initialMonth: calendarResult.data.month,
                initialError: null,
              };
            } else if (
              calendarResult.kind === "api" &&
              calendarResult.status === 401
            ) {
              loadState = { status: "unauthenticated" };
            } else if (
              calendarResult.kind === "api" &&
              calendarResult.status === 403
            ) {
              loadState = { status: "forbidden" };
            } else if (
              calendarResult.kind === "api" &&
              calendarResult.status === 404
            ) {
              loadState = { status: "not_found" };
            } else {
              loadState = {
                status: "ready",
                listing,
                initialCalendar: null,
                initialMonth: requestedMonth,
                initialError: calendarResult.message,
              };
            }
          }
        }
      }
    }
  }

  const retryActionPath = `/host/listings/${encodeURIComponent(id)}/calendar`;

  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader apiBaseUrl={apiBaseUrl} initialSession={session} />

      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
        <section className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Host Workspace
          </p>
          <h1 className="break-words text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Availability calendar
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
            Review monthly availability, block dates for maintenance or personal
            stays, and reopen nights whenever your listing is ready.
          </p>
        </section>

        {loadState.status === "unauthenticated" ? (
          <section
            aria-labelledby="calendar-signin-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
          >
            <h2
              id="calendar-signin-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              Sign in to manage this calendar
            </h2>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
              Sign in with the host account that owns this listing to view and
              update its availability calendar.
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
        ) : loadState.status === "forbidden" ? (
          <section
            aria-labelledby="calendar-forbidden-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-5 sm:p-6"
          >
            <h2
              id="calendar-forbidden-heading"
              className="text-base font-semibold text-danger sm:text-lg"
            >
              You do not have permission to manage this listing&apos;s calendar
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-danger">
              Only the owner of a listing can view or update its availability
              calendar.
            </p>
            <div className="mt-4">
              <Link
                href="/host"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Host Workspace
              </Link>
            </div>
          </section>
        ) : loadState.status === "not_found" ? (
          <section
            aria-labelledby="calendar-not-found-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
          >
            <h2
              id="calendar-not-found-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              Listing not found
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
              This listing does not exist or may have been removed.
            </p>
            <div className="mt-4">
              <Link
                href="/host"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Host Workspace
              </Link>
            </div>
          </section>
        ) : loadState.status === "error" ? (
          <section
            aria-labelledby="calendar-error-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-5 sm:p-6"
          >
            <h2
              id="calendar-error-heading"
              className="text-base font-semibold text-danger sm:text-lg"
            >
              Unable to load listing calendar
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-danger">
              {loadState.message}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <form method="get" action={retryActionPath}>
                {explicitValidMonth ? (
                  <input
                    type="hidden"
                    name="month"
                    value={explicitValidMonth}
                  />
                ) : null}
                <button
                  type="submit"
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Try again
                </button>
              </form>
              <Link
                href="/host"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Host Workspace
              </Link>
            </div>
          </section>
        ) : (
          <HostCalendarWorkspace
            apiBaseUrl={apiBaseUrl}
            listing={loadState.listing}
            initialCalendar={loadState.initialCalendar}
            initialMonth={loadState.initialMonth}
            initialError={loadState.initialError}
          />
        )}
      </main>
    </div>
  );
}
