import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { UserAvatar } from "@/components/user-avatar";
import { HostListingsDashboard } from "@/features/host-listings";
import { fetchHostBookings } from "@/lib/api/bookings";
import { resolveApiBaseUrl } from "@/lib/api/health";
import { fetchHostListings } from "@/lib/api/listings";
import { fetchHostReviews } from "@/lib/api/reviews";
import {
  getServerAuthSession,
  getServerSessionCookieHeader,
} from "@/lib/auth-session";
import type { HostListing } from "@/types/api";

// Read runtime API_BASE_URL and session cookie per request without caching across users.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Host Workspace | Mini-airbnb",
  description:
    "Manage your Mini-airbnb host profile, listings, and booking requests.",
};

const SERVER_FETCH_TIMEOUT_MS = 5_000;

export default async function HostPage() {
  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );
  let session = await getServerAuthSession(apiBaseUrl);

  let initialListings: HostListing[] = [];
  let initialListingsError: string | null = null;
  let pendingBookingsCount: number | null = null;
  let pendingBookingsError: string | null = null;
  let hostReviewsCount: number | null = null;
  let unrepliedReviewsCount: number | null = null;
  let hostReviewsError: string | null = null;

  if (session.status === "authenticated") {
    // Read cookies outside try/catch so Next.js dynamic bail-out signals propagate.
    const cookieHeader = await getServerSessionCookieHeader();

    if (!cookieHeader) {
      session = { status: "unauthenticated" };
    } else {
      const requestHeaders = { Cookie: cookieHeader };

      const [listingsOutcome, bookingsOutcome, reviewsOutcome] =
        await Promise.allSettled([
          fetchHostListings({
            baseUrl: apiBaseUrl,
            headers: requestHeaders,
            signal: AbortSignal.timeout(SERVER_FETCH_TIMEOUT_MS),
          }),
          fetchHostBookings(
            { status: "pending" },
            {
              baseUrl: apiBaseUrl,
              headers: requestHeaders,
              signal: AbortSignal.timeout(SERVER_FETCH_TIMEOUT_MS),
            },
          ),
          fetchHostReviews({
            baseUrl: apiBaseUrl,
            headers: requestHeaders,
            signal: AbortSignal.timeout(SERVER_FETCH_TIMEOUT_MS),
          }),
        ]);

      const hasUnauthorized =
        (listingsOutcome.status === "fulfilled" &&
          !listingsOutcome.value.ok &&
          listingsOutcome.value.kind === "api" &&
          listingsOutcome.value.status === 401) ||
        (bookingsOutcome.status === "fulfilled" &&
          !bookingsOutcome.value.ok &&
          bookingsOutcome.value.kind === "api" &&
          bookingsOutcome.value.status === 401) ||
        (reviewsOutcome.status === "fulfilled" &&
          !reviewsOutcome.value.ok &&
          reviewsOutcome.value.kind === "api" &&
          reviewsOutcome.value.status === 401);

      if (hasUnauthorized) {
        session = { status: "unauthenticated" };
      } else {
        if (listingsOutcome.status === "fulfilled") {
          if (listingsOutcome.value.ok) {
            initialListings = listingsOutcome.value.data.listings;
          } else {
            initialListingsError = listingsOutcome.value.message;
          }
        } else {
          initialListingsError =
            "Unable to load your listings from the local Mini-airbnb API. Check that the server is running and try again.";
        }

        if (bookingsOutcome.status === "fulfilled") {
          if (bookingsOutcome.value.ok) {
            pendingBookingsCount = bookingsOutcome.value.data.bookings.length;
          } else {
            pendingBookingsError = bookingsOutcome.value.message;
          }
        } else {
          pendingBookingsError =
            "Unable to check pending booking requests right now.";
        }

        if (reviewsOutcome.status === "fulfilled") {
          if (reviewsOutcome.value.ok) {
            const reviews = reviewsOutcome.value.data.reviews;
            hostReviewsCount = reviews.length;
            unrepliedReviewsCount = reviews.filter(
              (review) => review.host_reply === null,
            ).length;
          } else {
            hostReviewsError = reviewsOutcome.value.message;
          }
        } else {
          hostReviewsError = "Unable to check guest reviews right now.";
        }
      }
    }
  }

  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader apiBaseUrl={apiBaseUrl} initialSession={session} />

      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
        <section className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Host Hub
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Host Workspace
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
            Review your host profile details and keep track of your hosting
            activity in one place.
          </p>
        </section>

        {session.status === "unauthenticated" ? (
          <section
            aria-labelledby="host-signin-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
          >
            <h2
              id="host-signin-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              Sign in to open Host Workspace
            </h2>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
              Your listings, host profile, and booking requests require an
              authenticated Mini-airbnb session.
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
            aria-labelledby="host-error-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-5 sm:p-6"
          >
            <h2
              id="host-error-heading"
              className="text-base font-semibold text-danger sm:text-lg"
            >
              Unable to load Host Workspace
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-danger">
              {session.message}
            </p>
            <form method="get" action="/host" className="mt-4">
              <button
                type="submit"
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Retry
              </button>
            </form>
          </section>
        ) : (
          <>
            <section
              aria-labelledby="host-profile-summary-heading"
              className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 max-w-full flex-1 items-start gap-3.5">
                  <UserAvatar
                    fullName={session.user.full_name}
                    avatarUrl={session.user.avatar_url}
                    apiBaseUrl={apiBaseUrl}
                    size="md"
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Host Profile
                    </p>
                    <h2
                      id="host-profile-summary-heading"
                      className="break-words text-base font-semibold text-ink sm:text-lg"
                    >
                      {session.user.full_name}
                    </h2>
                    <p className="break-all text-sm text-ink-muted">
                      {session.user.email}
                    </p>
                    {session.user.phone ? (
                      <p className="break-words text-sm text-ink-muted">
                        Phone: {session.user.phone}
                      </p>
                    ) : null}
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center rounded-full border border-border bg-surface-subtle px-3 py-1 text-xs font-semibold text-ink">
                  {session.user.active_mode === "host"
                    ? "Host mode active"
                    : "Guest mode active"}
                </span>
              </div>

              <p className="mt-4 break-words text-sm leading-relaxed text-ink-muted">
                {session.user.bio ??
                  "Add a short bio and profile photo so guests recognize who is hosting them."}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-border pt-4">
                <Link
                  href="/profile"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Edit profile
                </Link>
              </div>
            </section>

            <HostListingsDashboard
              apiBaseUrl={apiBaseUrl}
              initialListings={initialListings}
              initialError={initialListingsError}
            />

            <section
              aria-labelledby="host-booking-requests-heading"
              className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    Reservations
                  </p>
                  <h2
                    id="host-booking-requests-heading"
                    className="text-base font-semibold text-ink sm:text-lg"
                  >
                    Booking Requests
                  </h2>
                </div>

                {pendingBookingsCount !== null && pendingBookingsCount > 0 ? (
                  <span className="inline-flex shrink-0 items-center rounded-full border border-warning-border bg-warning-surface px-3 py-1 text-xs font-semibold text-warning">
                    {pendingBookingsCount} pending
                  </span>
                ) : null}
              </div>

              {pendingBookingsError ? (
                <p className="mt-2 text-sm leading-relaxed text-danger">
                  {pendingBookingsError}
                </p>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                  {pendingBookingsCount === null || pendingBookingsCount === 0
                    ? "No pending requests right now."
                    : pendingBookingsCount === 1
                      ? "1 pending request awaiting your response."
                      : `${pendingBookingsCount} pending requests awaiting your response.`}
                </p>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Link
                  href="/host/bookings"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Review booking requests
                </Link>
              </div>
            </section>

            <section
              aria-labelledby="host-guest-reviews-heading"
              className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    Reviews
                  </p>
                  <h2
                    id="host-guest-reviews-heading"
                    className="text-base font-semibold text-ink sm:text-lg"
                  >
                    Guest Reviews
                  </h2>
                </div>

                {unrepliedReviewsCount !== null && unrepliedReviewsCount > 0 ? (
                  <span className="inline-flex shrink-0 items-center rounded-full border border-warning-border bg-warning-surface px-3 py-1 text-xs font-semibold text-warning">
                    {unrepliedReviewsCount} needs reply
                  </span>
                ) : null}
              </div>

              {hostReviewsError ? (
                <p className="mt-2 text-sm leading-relaxed text-danger">
                  {hostReviewsError}
                </p>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                  {hostReviewsCount === null || hostReviewsCount === 0
                    ? "No guest reviews yet across your listings."
                    : unrepliedReviewsCount !== null &&
                        unrepliedReviewsCount > 0
                      ? `${hostReviewsCount === 1 ? "1 guest review" : `${hostReviewsCount} guest reviews`} — ${unrepliedReviewsCount === 1 ? "1 awaiting your public reply." : `${unrepliedReviewsCount} awaiting your public reply.`}`
                      : `${hostReviewsCount === 1 ? "1 guest review" : `${hostReviewsCount} guest reviews`} — all replied to.`}
                </p>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Link
                  href="/host/reviews"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Open guest reviews
                </Link>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
