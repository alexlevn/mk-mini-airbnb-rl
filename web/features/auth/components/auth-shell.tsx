import Link from "next/link";

interface AuthShellProps {
  title: string;
  description: string;
  eyebrow?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function AuthShell({
  title,
  description,
  eyebrow = "Account",
  children,
  footer,
}: AuthShellProps) {
  return (
    <div className="min-h-dvh bg-surface">
      <header className="border-b border-border bg-surface-elevated">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <Link
            href="/"
            className="inline-flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl pr-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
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
          </Link>

          <Link
            href="/"
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm font-medium text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Back to home
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
        <section className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            {eyebrow}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {title}
          </h1>
          <p className="text-sm leading-relaxed text-ink-muted">{description}</p>
        </section>

        <section className="rounded-2xl border border-border bg-surface-elevated p-5 shadow-xs sm:p-6">
          {children}
        </section>

        {footer ? (
          <div className="text-center text-sm text-ink-muted">{footer}</div>
        ) : null}
      </main>
    </div>
  );
}
