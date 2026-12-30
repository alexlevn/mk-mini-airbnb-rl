import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { ConversationDetailWorkspace } from "@/features/inbox";
import { fetchConversationDetail } from "@/lib/api/conversations";
import { resolveApiBaseUrl } from "@/lib/api/health";
import {
  getServerAuthSession,
  getServerSessionCookieHeader,
} from "@/lib/auth-session";
import type { ConversationMessage, ConversationSummary } from "@/types/api";

// Read runtime API_BASE_URL, route params, and session per request.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Conversation | Mini-airbnb",
  description:
    "Read and send messages with your Mini-airbnb host or guest in real time.",
};

interface ConversationDetailPageProps {
  params: Promise<{
    id: string;
  }>;
}

type ConversationLoadState =
  | {
      status: "ready";
      conversation: ConversationSummary;
      messages: ConversationMessage[];
    }
  | { status: "not_found" }
  | { status: "forbidden" }
  | { status: "error"; message: string };

const SERVER_FETCH_TIMEOUT_MS = 5_000;

const CONVERSATION_LOAD_ERROR_MESSAGE =
  "Unable to load this conversation from the local Mini-airbnb API. Check that the server is running and try again.";

export default async function ConversationDetailPage({
  params,
}: ConversationDetailPageProps) {
  const { id } = await params;

  const apiBaseUrl = resolveApiBaseUrl(
    process.env.API_BASE_URL,
    process.env.NEXT_PUBLIC_API_BASE_URL,
  );
  let session = await getServerAuthSession(apiBaseUrl);
  let loadState: ConversationLoadState | null = null;

  if (session.status === "authenticated") {
    // Read cookies outside try/catch so Next.js dynamic bail-out signals propagate.
    const cookieHeader = await getServerSessionCookieHeader();

    if (!cookieHeader) {
      session = { status: "unauthenticated" };
    } else {
      try {
        const result = await fetchConversationDetail(id, {
          baseUrl: apiBaseUrl,
          headers: {
            Cookie: cookieHeader,
          },
          signal: AbortSignal.timeout(SERVER_FETCH_TIMEOUT_MS),
        });

        if (result.ok) {
          loadState = {
            status: "ready",
            conversation: result.data.conversation,
            messages: result.data.messages,
          };
        } else if (result.kind === "api" && result.status === 401) {
          session = { status: "unauthenticated" };
        } else if (
          result.kind === "api" &&
          (result.status === 404 || result.status === 400)
        ) {
          loadState = { status: "not_found" };
        } else if (result.kind === "api" && result.status === 403) {
          loadState = { status: "forbidden" };
        } else {
          loadState = {
            status: "error",
            message: result.message,
          };
        }
      } catch {
        loadState = {
          status: "error",
          message: CONVERSATION_LOAD_ERROR_MESSAGE,
        };
      }
    }
  }

  const retryActionPath = `/inbox/${encodeURIComponent(id)}`;

  return (
    <div className="min-h-dvh bg-surface">
      <SiteHeader apiBaseUrl={apiBaseUrl} initialSession={session} />

      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        {session.status === "unauthenticated" ? (
          <section
            aria-labelledby="conversation-signin-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8"
          >
            <h1
              id="conversation-signin-heading"
              className="text-xl font-bold tracking-tight text-ink sm:text-2xl"
            >
              Sign in to view this conversation
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
              Sign in or create an account to view and send messages with your
              host or guest.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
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
            aria-labelledby="conversation-session-error-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-6 sm:p-8"
          >
            <h1
              id="conversation-session-error-heading"
              className="text-xl font-bold tracking-tight text-danger sm:text-2xl"
            >
              Unable to load conversation
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-danger">
              {session.message}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <form method="get" action={retryActionPath}>
                <button
                  type="submit"
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Retry
                </button>
              </form>
              <Link
                href="/inbox"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Inbox
              </Link>
            </div>
          </section>
        ) : loadState?.status === "not_found" ? (
          <section
            aria-labelledby="conversation-not-found-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">
              Unavailable Conversation
            </p>
            <h1
              id="conversation-not-found-heading"
              className="mt-1 text-2xl font-bold tracking-tight text-ink"
            >
              Conversation not found
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
              This conversation does not exist or could not be found.
            </p>
            <div className="mt-5">
              <Link
                href="/inbox"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Inbox
              </Link>
            </div>
          </section>
        ) : loadState?.status === "forbidden" ? (
          <section
            aria-labelledby="conversation-forbidden-heading"
            className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-danger">
              Private Conversation
            </p>
            <h1
              id="conversation-forbidden-heading"
              className="mt-1 text-2xl font-bold tracking-tight text-ink"
            >
              Access denied
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
              Only the guest and host of this conversation can view or send
              messages.
            </p>
            <div className="mt-5">
              <Link
                href="/inbox"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Inbox
              </Link>
            </div>
          </section>
        ) : loadState?.status === "ready" ? (
          <ConversationDetailWorkspace
            apiBaseUrl={apiBaseUrl}
            currentUserId={session.user.id}
            initialConversation={loadState.conversation}
            initialMessages={loadState.messages}
          />
        ) : (
          <section
            aria-labelledby="conversation-load-error-heading"
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-surface p-6 sm:p-8"
          >
            <h1
              id="conversation-load-error-heading"
              className="text-xl font-bold tracking-tight text-danger sm:text-2xl"
            >
              Unable to load conversation
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-danger">
              {loadState?.message ?? CONVERSATION_LOAD_ERROR_MESSAGE}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <form method="get" action={retryActionPath}>
                <button
                  type="submit"
                  className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Retry
                </button>
              </form>
              <Link
                href="/inbox"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Inbox
              </Link>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
