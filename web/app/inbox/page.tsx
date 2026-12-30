import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { InboxWorkspace } from "@/features/inbox";
import { fetchConversations } from "@/lib/api/conversations";
import { resolveApiBaseUrl } from "@/lib/api/health";
import {
  getServerAuthSession,
  getServerSessionCookieHeader,
} from "@/lib/auth-session";
import type { ConversationSummary } from "@/types/api";

// Read runtime API_BASE_URL and session cookie per request without caching across users.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Inbox | Mini-airbnb",
  description:
    "View and manage your Mini-airbnb guest and host conversations in one shared inbox.",
};

const SERVER_FETCH_TIMEOUT_MS = 5_000;

const INBOX_LOAD_ERROR_MESSAGE =
  "Unable to load your inbox from the local Mini-airbnb API. Check that the server is running and try again.";

export default async function InboxPage() {
  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );
  let session = await getServerAuthSession(apiBaseUrl);

  let initialConversations: ConversationSummary[] = [];
  let initialError: string | null = null;

  if (session.status === "authenticated") {
    // Read cookies outside try/catch so Next.js dynamic bail-out signals propagate.
    const cookieHeader = await getServerSessionCookieHeader();

    if (!cookieHeader) {
      session = { status: "unauthenticated" };
    } else {
      try {
        const result = await fetchConversations({
          baseUrl: apiBaseUrl,
          headers: {
            Cookie: cookieHeader,
          },
          signal: AbortSignal.timeout(SERVER_FETCH_TIMEOUT_MS),
        });

        if (result.ok) {
          initialConversations = result.data.conversations;
        } else if (result.kind === "api" && result.status === 401) {
          session = { status: "unauthenticated" };
        } else {
          initialError = result.message;
        }
      } catch {
        initialError = INBOX_LOAD_ERROR_MESSAGE;
      }
    }
  }

  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader apiBaseUrl={apiBaseUrl} initialSession={session} />

      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-12">
        <section className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Messaging
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Inbox
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
            Chat with hosts and guests about listings and bookings. Your
            conversations stay together whether you are browsing as a Guest or
            Host.
          </p>
        </section>

        {session.status === "unauthenticated" ? (
          <section
            aria-labelledby="inbox-signin-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-5 sm:p-6"
          >
            <h2
              id="inbox-signin-heading"
              className="text-base font-semibold text-ink sm:text-lg"
            >
              Sign in to view your inbox
            </h2>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
              Sign in or create an account to read and reply to guest and host
              messages.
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
            aria-labelledby="inbox-session-error-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-5 sm:p-6"
          >
            <h2
              id="inbox-session-error-heading"
              className="text-base font-semibold text-danger sm:text-lg"
            >
              Unable to load inbox
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-danger">
              {session.message}
            </p>
            <form method="get" action="/inbox" className="mt-4">
              <button
                type="submit"
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Retry
              </button>
            </form>
          </section>
        ) : (
          <InboxWorkspace
            apiBaseUrl={apiBaseUrl}
            currentUserId={session.user.id}
            initialConversations={initialConversations}
            initialError={initialError}
          />
        )}
      </main>
    </div>
  );
}
