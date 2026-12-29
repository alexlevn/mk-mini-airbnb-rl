import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { ListingEditorWorkspace } from "@/features/host-listings";
import { resolveApiBaseUrl } from "@/lib/api/health";
import { fetchHostListing } from "@/lib/api/listings";
import {
  getServerAuthSession,
  getServerSessionCookieHeader,
} from "@/lib/auth-session";
import type { HostListing } from "@/types/api";

// Read runtime API_BASE_URL and session cookie per request without caching across users.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Edit Listing | Mini-airbnb",
  description:
    "Edit your Mini-airbnb listing details, manage photos, and control publication status.",
};

interface EditHostListingPageProps {
  params: Promise<{
    id: string;
  }>;
}

type ListingLoadState =
  | { status: "ready"; listing: HostListing }
  | { status: "unauthenticated" }
  | { status: "forbidden" }
  | { status: "not_found" }
  | { status: "error"; message: string };

export default async function EditHostListingPage({
  params,
}: EditHostListingPageProps) {
  const { id } = await params;
  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );
  const session = await getServerAuthSession(apiBaseUrl);

  let loadState: ListingLoadState;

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
      try {
        const result = await fetchHostListing(id, {
          baseUrl: apiBaseUrl,
          headers: {
            Cookie: cookieHeader,
          },
          signal: AbortSignal.timeout(5_000),
        });

        if (result.ok) {
          loadState = { status: "ready", listing: result.data.listing };
        } else if (result.kind === "api" && result.status === 401) {
          loadState = { status: "unauthenticated" };
        } else if (result.kind === "api" && result.status === 403) {
          loadState = { status: "forbidden" };
        } else if (
          result.kind === "api" &&
          (result.status === 404 || result.status === 400)
        ) {
          loadState = { status: "not_found" };
        } else {
          loadState = { status: "error", message: result.message };
        }
      } catch {
        loadState = {
          status: "error",
          message:
            "Unable to load this listing from the local Mini-airbnb API. Check that the server is running and try again.",
        };
      }
    }
  }

  const retryHref = `/host/listings/${encodeURIComponent(id)}/edit`;

  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader apiBaseUrl={apiBaseUrl} initialSession={session} />

      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
        <section className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Host Workspace
          </p>
          <h1 className="break-words text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {loadState.status === "ready"
              ? loadState.listing.title
              : "Edit listing"}
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
            Manage publication status, organize up to 15 photos, and update your
            listing details.
          </p>
        </section>

        {loadState.status === "unauthenticated" ? (
          <section
            aria-labelledby="edit-listing-signin-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
          >
            <h2
              id="edit-listing-signin-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              Sign in to edit this listing
            </h2>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
              Sign in with the host account that owns this listing to manage its
              photos and details.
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
            aria-labelledby="edit-listing-forbidden-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-5 sm:p-6"
          >
            <h2
              id="edit-listing-forbidden-heading"
              className="text-base font-semibold text-danger sm:text-lg"
            >
              You do not have permission to edit this listing
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-danger">
              Only the owner of a listing can view its private address, manage
              its photos, or change its publication status.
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
            aria-labelledby="edit-listing-not-found-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
          >
            <h2
              id="edit-listing-not-found-heading"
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
            aria-labelledby="edit-listing-error-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-5 sm:p-6"
          >
            <h2
              id="edit-listing-error-heading"
              className="text-base font-semibold text-danger sm:text-lg"
            >
              Unable to load listing
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-danger">
              {loadState.message}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <form method="get" action={retryHref}>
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
          <ListingEditorWorkspace
            apiBaseUrl={apiBaseUrl}
            mode="edit"
            initialListing={loadState.listing}
          />
        )}
      </main>
    </div>
  );
}
