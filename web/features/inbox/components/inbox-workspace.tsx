"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UserAvatar } from "@/components/user-avatar";
import { BOOKING_STATUS_LABELS, formatUtcDateTime } from "@/lib/api/bookings";
import {
  CONVERSATION_POLL_INTERVAL_MS,
  CONVERSATION_ROLE_LABELS,
  fetchConversations,
} from "@/lib/api/conversations";
import { isAbortError } from "@/lib/api/health";
import { resolveListingPhotoSrc } from "@/lib/api/listings";
import { formatIsoDate } from "@/lib/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type {
  BookingStatus,
  ConversationRole,
  ConversationSummary,
} from "@/types/api";

interface InboxWorkspaceProps {
  apiBaseUrl: string;
  currentUserId: string;
  initialConversations: ConversationSummary[];
  initialError: string | null;
}

interface InboxOverride {
  baseConversations: ConversationSummary[];
  baseError: string | null;
  conversations: ConversationSummary[];
  error: string | null;
}

const BOOKING_STATUS_BADGE_CLASSES: Readonly<Record<BookingStatus, string>> = {
  pending: "border-warning-border bg-warning-surface text-warning",
  confirmed: "border-success-border bg-success-surface text-success",
  declined: "border-danger-border bg-danger-surface text-danger",
  cancelled_by_guest: "border-danger-border bg-danger-surface text-danger",
  cancelled_by_host: "border-danger-border bg-danger-surface text-danger",
  expired: "border-border bg-surface-subtle text-ink-muted",
  completed: "border-border bg-surface-subtle text-ink",
};

const ROLE_BADGE_CLASSES: Readonly<Record<ConversationRole, string>> = {
  guest: "border-border bg-surface-subtle text-ink-muted",
  host: "border-border bg-surface-subtle text-ink",
};

const INBOX_LOAD_ERROR_MESSAGE =
  "Unable to load your inbox from the local Mini-airbnb API. Check that the server is running and try again.";

function safeFormatIsoDate(isoDate: string): string {
  try {
    return formatIsoDate(isoDate);
  } catch {
    return isoDate;
  }
}

function safeFormatUtcDateTime(isoTimestamp: string): string {
  try {
    return formatUtcDateTime(isoTimestamp);
  } catch {
    return isoTimestamp;
  }
}

function formatConversationCount(count: number): string {
  return count === 1 ? "1 conversation" : `${count} conversations`;
}

export function InboxWorkspace({
  apiBaseUrl,
  currentUserId,
  initialConversations,
  initialError,
}: InboxWorkspaceProps) {
  const router = useRouter();
  const isHydrated = useHydrated();
  const [override, setOverride] = useState<InboxOverride | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [failedImageUrls, setFailedImageUrls] = useState<
    Readonly<Record<string, true>>
  >({});

  // Ref locks prevent overlapping polls or same-render double clicks; sequence drops stale replies.
  const mountedRef = useRef(false);
  const inFlightRef = useRef(false);
  const manualLockRef = useRef(false);
  const manualSeqRef = useRef(0);
  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const hasMatchingOverride =
    override !== null &&
    override.baseConversations === initialConversations &&
    override.baseError === initialError;
  const conversations = hasMatchingOverride
    ? override.conversations
    : initialConversations;
  const loadError = hasMatchingOverride ? override.error : initialError;

  const loadConversations = useCallback(
    async (source: "poll" | "manual") => {
      if (source === "poll") {
        if (inFlightRef.current) {
          return;
        }
      } else {
        if (manualLockRef.current) {
          return;
        }
        // Cancel any in-flight background poll so manual refresh/retry responds immediately.
        abortControllerRef.current?.abort();
        manualLockRef.current = true;
        setIsRefreshing(true);
      }

      inFlightRef.current = true;
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const seq = ++requestSeqRef.current;
      if (source === "manual") {
        manualSeqRef.current = seq;
      }

      const preserveListWithError = (message: string) => {
        setOverride((prev) => {
          const currentList =
            prev !== null &&
            prev.baseConversations === initialConversations &&
            prev.baseError === initialError
              ? prev.conversations
              : initialConversations;
          return {
            baseConversations: initialConversations,
            baseError: initialError,
            conversations: currentList,
            error: message,
          };
        });
      };

      try {
        const result = await fetchConversations({
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        });

        if (!mountedRef.current || seq !== requestSeqRef.current) {
          return;
        }

        if (result.ok) {
          setOverride({
            baseConversations: initialConversations,
            baseError: initialError,
            conversations: result.data.conversations,
            error: null,
          });
          return;
        }

        if (result.kind === "api" && result.status === 401) {
          router.refresh();
          return;
        }

        preserveListWithError(result.message);
      } catch (error) {
        if (
          !mountedRef.current ||
          isAbortError(error, controller.signal) ||
          seq !== requestSeqRef.current
        ) {
          return;
        }

        preserveListWithError(INBOX_LOAD_ERROR_MESSAGE);
      } finally {
        if (seq === requestSeqRef.current) {
          inFlightRef.current = false;
          abortControllerRef.current = null;
        }
        if (
          source === "manual" &&
          manualSeqRef.current === seq &&
          mountedRef.current
        ) {
          manualLockRef.current = false;
          setIsRefreshing(false);
        }
      }
    },
    [apiBaseUrl, initialConversations, initialError, router],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      inFlightRef.current = false;
      manualLockRef.current = false;
    };
  }, []);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void loadConversations("poll");
    }, CONVERSATION_POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [loadConversations]);

  const totalUnread = conversations.reduce(
    (sum, item) => sum + item.unread_count,
    0,
  );

  return (
    <section aria-label="Your conversations" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-ink-muted">
          <span className="font-semibold text-ink">
            {formatConversationCount(conversations.length)}
          </span>
          {totalUnread > 0 ? (
            <span className="inline-flex items-center rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
              {totalUnread} unread
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => {
            void loadConversations("manual");
          }}
          disabled={!isHydrated || isRefreshing}
          className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRefreshing ? "cursor-not-allowed opacity-60" : ""}`}
        >
          {isRefreshing ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger-border bg-danger-surface p-4 text-sm text-danger sm:p-5"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">Unable to load inbox</p>
            <p className="leading-relaxed">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadConversations("manual");
            }}
            disabled={!isHydrated || isRefreshing}
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRefreshing ? "cursor-not-allowed opacity-60" : ""}`}
          >
            {isRefreshing ? "Retrying..." : "Retry"}
          </button>
        </div>
      ) : null}

      {!loadError && conversations.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-ink">
            No conversations yet
          </h2>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
            When you message a host about a listing or coordinate with a guest
            on a booking, your conversations will appear here.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Explore stays
            </Link>
            <Link
              href="/host"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Host Hub
            </Link>
          </div>
        </div>
      ) : null}

      {conversations.length > 0 ? (
        <ul className="space-y-4">
          {conversations.map((conversation) => {
            const coverSrc = resolveListingPhotoSrc(
              conversation.listing.cover_photo_url,
              apiBaseUrl,
            );
            const showCover = coverSrc !== null && !failedImageUrls[coverSrc];
            const roleLabel =
              CONVERSATION_ROLE_LABELS[conversation.viewer_role];
            const roleBadgeClass = ROLE_BADGE_CLASSES[conversation.viewer_role];
            const activityTimestamp =
              conversation.last_message_at ??
              conversation.last_message?.created_at ??
              conversation.created_at;
            const lastMessagePrefix =
              conversation.last_message?.sender_id === currentUserId
                ? "You: "
                : "";

            return (
              <li key={conversation.id}>
                <article
                  aria-label={`${conversation.counterpart.full_name} — ${conversation.listing.title}`}
                  className="overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-2xs transition-colors hover:border-ink-muted"
                >
                  <Link
                    href={`/inbox/${conversation.id}`}
                    className="flex min-h-11 flex-col focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:flex-row"
                  >
                    <div className="relative aspect-[16/10] w-full shrink-0 bg-surface-subtle sm:aspect-auto sm:w-44">
                      {showCover ? (
                        <Image
                          src={coverSrc}
                          alt={conversation.listing.title}
                          fill
                          unoptimized
                          sizes="(max-width: 639px) 100vw, 176px"
                          className="object-cover"
                          onError={() => {
                            setFailedImageUrls((prev) =>
                              prev[coverSrc]
                                ? prev
                                : { ...prev, [coverSrc]: true },
                            );
                          }}
                        />
                      ) : (
                        <div className="flex h-full min-h-32 items-center justify-center px-4 text-center text-xs font-medium text-ink-muted">
                          No listing photo
                        </div>
                      )}
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-3 p-4 sm:p-5">
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar
                              fullName={conversation.counterpart.full_name}
                              avatarUrl={conversation.counterpart.avatar_url}
                              apiBaseUrl={apiBaseUrl}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-ink">
                                {conversation.counterpart.full_name}
                              </p>
                              <span
                                className={`mt-0.5 inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${roleBadgeClass}`}
                              >
                                {roleLabel}
                              </span>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            {conversation.unread_count > 0 ? (
                              <span className="inline-flex items-center rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
                                {conversation.unread_count} unread
                              </span>
                            ) : null}
                            <span className="text-xs text-ink-muted">
                              {safeFormatUtcDateTime(activityTimestamp)}
                            </span>
                          </div>
                        </div>

                        <div className="min-w-0 space-y-1">
                          <h2 className="break-words text-base font-semibold text-ink">
                            {conversation.listing.title}
                          </h2>
                          <p className="break-words text-xs text-ink-muted">
                            {conversation.listing.neighborhood},{" "}
                            {conversation.listing.city}
                          </p>
                        </div>

                        {conversation.booking ? (
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-semibold ${BOOKING_STATUS_BADGE_CLASSES[conversation.booking.status]}`}
                            >
                              {BOOKING_STATUS_LABELS[conversation.booking.status]}
                            </span>
                            <span className="font-medium text-ink-muted">
                              {safeFormatIsoDate(conversation.booking.check_in)}{" "}
                              –{" "}
                              {safeFormatIsoDate(conversation.booking.check_out)}
                            </span>
                          </div>
                        ) : null}
                      </div>

                      <div className="min-w-0 border-t border-border pt-2.5">
                        {conversation.last_message ? (
                          <p className="line-clamp-2 break-words text-sm leading-relaxed text-ink">
                            {lastMessagePrefix ? (
                              <span className="font-semibold text-ink-muted">
                                {lastMessagePrefix}
                              </span>
                            ) : null}
                            {conversation.last_message.body}
                          </p>
                        ) : (
                          <p className="text-sm italic text-ink-muted">
                            No messages yet — open to start the conversation.
                          </p>
                        )}
                      </div>
                    </div>
                  </Link>
                </article>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
