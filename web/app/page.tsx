import { HealthStatusCard } from "@/components/health-status-card";
import { DEFAULT_API_BASE_URL } from "@/lib/api/health";

// Read runtime API_BASE_URL per request so E2E and local servers can inject ports without rebuilds.
export const dynamic = "force-dynamic";

function resolveServerApiBaseUrl(): string {
  return (
    process.env.API_BASE_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    DEFAULT_API_BASE_URL
  );
}

export default function HomePage() {
  const apiBaseUrl = resolveServerApiBaseUrl();

  return (
    <div className="min-h-dvh bg-surface">
      <header className="border-b border-border bg-surface-elevated">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink"
              aria-hidden="true"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-5 w-5"
              >
                <path d="M3 10.5 12 3l9 7.5" />
                <path d="M5.5 9.5V20h13V9.5" />
                <path d="M9.5 20v-5.5h5V20" />
              </svg>
            </span>
            <span className="truncate text-lg font-semibold tracking-tight text-ink">
              Mini-airbnb
            </span>
          </div>
          <span className="shrink-0 rounded-full border border-border bg-surface-subtle px-3 py-1 text-xs font-medium text-ink-muted">
            Local Environment
          </span>
        </div>
      </header>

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
