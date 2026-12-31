import Link from "next/link";
import { HealthStatusCard } from "@/components/health-status-card";
import { SiteHeader } from "@/components/site-header";
import { UserAvatar } from "@/components/user-avatar";
import { ExploreStaysWorkspace } from "@/features/explore";
import { resolveApiBaseUrl } from "@/lib/api/health";
import {
  parseSearchFiltersFromParams,
  searchPublicListings,
} from "@/lib/api/search";
import {
  getServerAuthSession,
  getServerSessionCookieHeader,
} from "@/lib/auth-session";
import type {
  PublicListingSearchFilters,
  PublicListingSummary,
} from "@/types/api";

// Read runtime API_BASE_URL, search params, and session cookie per request without caching across users.
export const dynamic = "force-dynamic";

interface HomePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

interface InitialSearchResult {
  listings: PublicListingSummary[];
  error: string | null;
}

const INITIAL_SEARCH_ERROR_MESSAGE =
  "Unable to load published stays from the local Mini-airbnb API. Check that the server is running and try again.";

async function loadInitialPublicListings(
  filters: PublicListingSearchFilters,
  apiBaseUrl: string,
  cookieHeader: string | null,
): Promise<InitialSearchResult> {
  try {
    const result = await searchPublicListings(filters, {
      baseUrl: apiBaseUrl,
      headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
      signal: AbortSignal.timeout(5_000),
    });

    if (result.ok) {
      return {
        listings: result.data.listings,
        error: null,
      };
    }

    return {
      listings: [],
      error: result.message,
    };
  } catch {
    return {
      listings: [],
      error: INITIAL_SEARCH_ERROR_MESSAGE,
    };
  }
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const resolvedSearchParams = await searchParams;
  const initialFilters = parseSearchFiltersFromParams(resolvedSearchParams);
  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );

  // Read session cookie outside catch blocks so Next.js dynamic bail-out signals propagate.
  const cookieHeader = await getServerSessionCookieHeader();

  // Fetch session and published stays in parallel while forwarding the session cookie for is_favorited.
  const [session, initialSearch] = await Promise.all([
    getServerAuthSession(apiBaseUrl),
    loadInitialPublicListings(initialFilters, apiBaseUrl, cookieHeader),
  ]);

  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader apiBaseUrl={apiBaseUrl} initialSession={session} />

      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        <header className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Mini-airbnb
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Explore published stays
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
            Filter available places to stay by location, travel dates, guests,
            nightly rate, property type, and amenities.
          </p>
        </header>

        <section aria-label="Explore stays">
          <ExploreStaysWorkspace
            apiBaseUrl={apiBaseUrl}
            initialListings={initialSearch.listings}
            initialFilters={initialFilters}
            initialError={initialSearch.error}
            isAuthenticated={session.status === "authenticated"}
          />
        </section>

        {session.status === "authenticated" ? (
          <section
            aria-labelledby="signed-in-account-heading"
            className="rounded-2xl border border-success-border bg-success-surface p-5 sm:p-6"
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
                  <p className="text-xs font-semibold uppercase tracking-wider text-success">
                    Active Session
                  </p>
                  <h2
                    id="signed-in-account-heading"
                    className="break-words text-base font-semibold text-ink sm:text-lg"
                  >
                    Signed in as {session.user.full_name}
                  </h2>
                  <p className="break-all text-sm text-ink-muted">
                    {session.user.email}
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center rounded-full border border-success-border bg-surface-elevated px-3 py-1 text-xs font-semibold text-success">
                {session.user.active_mode === "host" ? "Host" : "Guest"}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-success-border/60 pt-4">
              <Link
                href="/profile"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Manage profile
              </Link>
              {session.user.active_mode === "host" ? (
                <Link
                  href="/host"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Open Host Hub
                </Link>
              ) : null}
            </div>
          </section>
        ) : null}

        <section
          aria-labelledby="local-workspace-heading"
          className="space-y-4 border-t border-border pt-6"
        >
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">
              Local workspace
            </p>
            <h2
              id="local-workspace-heading"
              className="text-lg font-bold tracking-tight text-ink sm:text-xl"
            >
              Mini-airbnb Web Foundation
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-ink-muted">
              This local web client connects to the Mini-airbnb API, PostgreSQL
              database, and Mailpit inbox so every feature builds on a verified
              end-to-end stack.
            </p>
          </div>

          <HealthStatusCard apiBaseUrl={apiBaseUrl} />

          <section
            aria-label="Platform conventions"
            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
          >
            <div className="min-w-0 rounded-2xl border border-border bg-surface-elevated p-4">
              <p className="text-xs font-medium text-ink-muted">Currency</p>
              <p className="mt-1 text-sm font-semibold text-ink">
                USD integer cents
              </p>
            </div>
            <div className="min-w-0 rounded-2xl border border-border bg-surface-elevated p-4">
              <p className="text-xs font-medium text-ink-muted">Dates</p>
              <p className="mt-1 text-sm font-semibold text-ink">
                ISO YYYY-MM-DD (UTC)
              </p>
            </div>
            <div className="min-w-0 rounded-2xl border border-border bg-surface-elevated p-4">
              <p className="text-xs font-medium text-ink-muted">Interface</p>
              <p className="mt-1 text-sm font-semibold text-ink">
                English (en-US)
              </p>
            </div>
          </section>
        </section>
      </main>
    </div>
  );
}
