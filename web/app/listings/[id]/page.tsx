import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { ListingDetailWorkspace } from "@/features/explore";
import { resolveApiBaseUrl } from "@/lib/api/health";
import {
  MAX_SEARCH_GUESTS,
  MAX_STAY_NIGHTS,
  calculateStayNights,
  fetchListingQuote,
  fetchPublicListingDetail,
  isValidCalendarMonth,
} from "@/lib/api/search";
import {
  getServerAuthSession,
  getServerSessionCookieHeader,
} from "@/lib/auth-session";
import type {
  ListingQuote,
  PublicListingCalendarMonth,
  PublicListingDetail,
  ReviewItem,
} from "@/types/api";

// Read runtime API_BASE_URL, route params, query params, and session per request.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Stay Details | Mini-airbnb",
  description:
    "View listing photos, monthly availability, amenities, cancellation policy, and full USD price breakdown on Mini-airbnb.",
};

interface ListingDetailPageProps {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

type DetailPageLoadState =
  | {
      status: "ready";
      listing: PublicListingDetail;
      calendar: PublicListingCalendarMonth;
      reviews: ReviewItem[];
      initialQuote: ListingQuote | null;
      initialQuoteError: string | null;
    }
  | { status: "not_found" }
  | { status: "error"; message: string };

const STRICT_INT_RE = /^\d+$/;

const DETAIL_LOAD_ERROR_MESSAGE =
  "Unable to load this stay from the local Mini-airbnb API. Check that the server is running and try again.";

const QUOTE_LOAD_ERROR_MESSAGE =
  "Unable to calculate the stay price from the local Mini-airbnb API. Check that the server is running and try again.";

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

function parseDetailSearchParams(
  raw: Record<string, string | string[] | undefined>,
): {
  checkIn: string;
  checkOut: string;
  guests: number;
  requestedMonth: string | undefined;
  explicitValidMonth: string | null;
  hasValidQuoteDates: boolean;
} {
  const rawCheckIn = getFirstParam(raw.check_in)?.trim() ?? "";
  const rawCheckOut = getFirstParam(raw.check_out)?.trim() ?? "";
  let checkIn = "";
  let checkOut = "";
  let hasValidQuoteDates = false;

  if (rawCheckIn && rawCheckOut) {
    const nights = calculateStayNights(rawCheckIn, rawCheckOut);
    if (nights !== null && nights <= MAX_STAY_NIGHTS) {
      checkIn = rawCheckIn;
      checkOut = rawCheckOut;
      hasValidQuoteDates = true;
    }
  }

  let guests = 1;
  const rawGuests = getFirstParam(raw.guests)?.trim();
  if (rawGuests && STRICT_INT_RE.test(rawGuests)) {
    const parsed = Number.parseInt(rawGuests, 10);
    if (
      Number.isSafeInteger(parsed) &&
      parsed >= 1 &&
      parsed <= MAX_SEARCH_GUESTS
    ) {
      guests = parsed;
    }
  }

  const rawMonth = getFirstParam(raw.month)?.trim();
  let explicitValidMonth: string | null = null;
  let requestedMonth: string | undefined;

  if (rawMonth && isValidCalendarMonth(rawMonth)) {
    explicitValidMonth = rawMonth;
    requestedMonth = rawMonth;
  } else if (hasValidQuoteDates) {
    requestedMonth = checkIn.slice(0, 7);
  }

  return {
    checkIn,
    checkOut,
    guests,
    requestedMonth,
    explicitValidMonth,
    hasValidQuoteDates,
  };
}

export default async function ListingDetailPage({
  params,
  searchParams,
}: ListingDetailPageProps) {
  const [{ id }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);
  const parsedQuery = parseDetailSearchParams(resolvedSearchParams);
  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );
  // Read session cookie outside catch blocks so Next.js dynamic bail-out signals propagate.
  const cookieHeader = await getServerSessionCookieHeader();

  const [session, detailSettled, quoteSettled] = await Promise.all([
    getServerAuthSession(apiBaseUrl),
    fetchPublicListingDetail(id, parsedQuery.requestedMonth, {
      baseUrl: apiBaseUrl,
      headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
      signal: AbortSignal.timeout(5_000),
    }).then(
      (value) => ({ status: "fulfilled" as const, value }),
      () => ({ status: "rejected" as const }),
    ),
    parsedQuery.hasValidQuoteDates
      ? fetchListingQuote(
          id,
          {
            check_in: parsedQuery.checkIn,
            check_out: parsedQuery.checkOut,
            guests: parsedQuery.guests,
          },
          {
            baseUrl: apiBaseUrl,
            signal: AbortSignal.timeout(5_000),
          },
        ).then(
          (value) => ({ status: "fulfilled" as const, value }),
          () => ({ status: "rejected" as const }),
        )
      : Promise.resolve(null),
  ]);

  let loadState: DetailPageLoadState;

  if (detailSettled.status === "rejected") {
    loadState = {
      status: "error",
      message: DETAIL_LOAD_ERROR_MESSAGE,
    };
  } else {
    const detailResult = detailSettled.value;
    if (!detailResult.ok) {
      if (
        detailResult.kind === "api" &&
        (detailResult.status === 404 || detailResult.status === 400)
      ) {
        loadState = { status: "not_found" };
      } else {
        loadState = {
          status: "error",
          message: detailResult.message,
        };
      }
    } else {
      let initialQuote: ListingQuote | null = null;
      let initialQuoteError: string | null = null;

      if (quoteSettled !== null) {
        if (quoteSettled.status === "rejected") {
          initialQuoteError = QUOTE_LOAD_ERROR_MESSAGE;
        } else if (quoteSettled.value.ok) {
          initialQuote = quoteSettled.value.data.quote;
        } else {
          initialQuoteError = quoteSettled.value.message;
        }
      }

      loadState = {
        status: "ready",
        listing: detailResult.data.listing,
        calendar: detailResult.data.calendar,
        reviews: detailResult.data.reviews,
        initialQuote,
        initialQuoteError,
      };
    }
  }

  const retryActionPath = `/listings/${encodeURIComponent(id)}`;

  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader apiBaseUrl={apiBaseUrl} initialSession={session} />

      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        {loadState.status === "not_found" ? (
          <section
            aria-labelledby="stay-not-found-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">
              Unavailable Stay
            </p>
            <h1
              id="stay-not-found-heading"
              className="mt-1 text-2xl font-bold tracking-tight text-ink"
            >
              Stay not found
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
              This stay does not exist, is no longer published, or may have been
              removed by its host.
            </p>
            <div className="mt-5">
              <Link
                href="/"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Explore
              </Link>
            </div>
          </section>
        ) : loadState.status === "error" ? (
          <section
            aria-labelledby="stay-load-error-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-6 sm:p-8"
          >
            <h1
              id="stay-load-error-heading"
              className="text-xl font-bold tracking-tight text-danger sm:text-2xl"
            >
              Unable to load stay details
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-danger">
              {loadState.message}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <form method="get" action={retryActionPath}>
                {parsedQuery.hasValidQuoteDates ? (
                  <>
                    <input
                      type="hidden"
                      name="check_in"
                      value={parsedQuery.checkIn}
                    />
                    <input
                      type="hidden"
                      name="check_out"
                      value={parsedQuery.checkOut}
                    />
                    <input
                      type="hidden"
                      name="guests"
                      value={String(parsedQuery.guests)}
                    />
                  </>
                ) : null}
                {parsedQuery.explicitValidMonth ? (
                  <input
                    type="hidden"
                    name="month"
                    value={parsedQuery.explicitValidMonth}
                  />
                ) : null}
                <button
                  type="submit"
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Retry
                </button>
              </form>
              <Link
                href="/"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Explore
              </Link>
            </div>
          </section>
        ) : (
          <ListingDetailWorkspace
            apiBaseUrl={apiBaseUrl}
            listing={loadState.listing}
            initialCalendar={loadState.calendar}
            initialReviews={loadState.reviews}
            initialCheckIn={parsedQuery.checkIn}
            initialCheckOut={parsedQuery.checkOut}
            initialGuests={parsedQuery.guests}
            initialQuote={loadState.initialQuote}
            initialQuoteError={loadState.initialQuoteError}
            currentUser={
              session.status === "authenticated" ? session.user : null
            }
          />
        )}
      </main>
    </div>
  );
}
