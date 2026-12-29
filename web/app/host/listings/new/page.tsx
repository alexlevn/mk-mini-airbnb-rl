import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { ListingEditorWorkspace } from "@/features/host-listings";
import { resolveApiBaseUrl } from "@/lib/api/health";
import { getServerAuthSession } from "@/lib/auth-session";

// Read runtime API_BASE_URL and session cookie per request without caching across users.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Create Listing | Mini-airbnb",
  description:
    "Create a new Mini-airbnb listing draft with property details, pricing, and house rules.",
};

export default async function NewHostListingPage() {
  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );
  const session = await getServerAuthSession(apiBaseUrl);

  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader apiBaseUrl={apiBaseUrl} initialSession={session} />

      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
        <section className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Host Workspace
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Create a listing
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
            Enter your stay details and save a draft. Next, you can upload 1–15
            photos and publish your listing.
          </p>
        </section>

        {session.status === "unauthenticated" ? (
          <section
            aria-labelledby="new-listing-signin-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
          >
            <h2
              id="new-listing-signin-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              Sign in to create a listing
            </h2>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
              Creating and managing host listings requires an authenticated
              Mini-airbnb account.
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
            aria-labelledby="new-listing-error-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-5 sm:p-6"
          >
            <h2
              id="new-listing-error-heading"
              className="text-base font-semibold text-danger sm:text-lg"
            >
              Unable to load listing editor
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-danger">
              {session.message}
            </p>
            <form method="get" action="/host/listings/new" className="mt-4">
              <button
                type="submit"
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Try again
              </button>
            </form>
          </section>
        ) : (
          <ListingEditorWorkspace apiBaseUrl={apiBaseUrl} mode="create" />
        )}
      </main>
    </div>
  );
}
