import { HealthStatusCard } from "@/components/health-status-card";
import { SiteHeader } from "@/components/site-header";
import { resolveApiBaseUrl } from "@/lib/api/health";
import { getServerAuthSession } from "@/lib/auth-session";

// Read runtime API_BASE_URL and session cookie per request without caching across users.
export const dynamic = "force-dynamic";

export default async function HomePage() {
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
            Workspace Ready
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Mini-airbnb Web Foundation
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
            This local web client connects to the Mini-airbnb API, PostgreSQL
            database, and Mailpit inbox so every feature builds on a verified
            end-to-end stack.
          </p>
        </section>

        {session.status === "authenticated" ? (
          <section
            aria-labelledby="signed-in-account-heading"
            className="rounded-2xl border border-success-border bg-success-surface p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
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
              <span className="inline-flex shrink-0 items-center rounded-full border border-success-border bg-surface-elevated px-3 py-1 text-xs font-semibold text-success">
                {session.user.active_mode === "host" ? "Host" : "Guest"}
              </span>
            </div>
          </section>
        ) : null}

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
      </main>
    </div>
  );
}
