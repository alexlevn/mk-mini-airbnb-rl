"use client";

import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UserAvatar } from "@/components/user-avatar";
import { BOOKING_STATUS_LABELS, formatUtcDateTime } from "@/lib/api/bookings";
import {
  CONVERSATION_POLL_INTERVAL_MS,
  CONVERSATION_ROLE_LABELS,
  MAX_MESSAGE_BODY_LENGTH,
  fetchConversationDetail,
  markConversationRead,
  mergeConversationMessages,
  sendConversationMessage,
  sendConversationMessageInputSchema,
} from "@/lib/api/conversations";
import { isAbortError } from "@/lib/api/health";
import { resolveListingPhotoSrc } from "@/lib/api/listings";
import { formatIsoDate } from "@/lib/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type {
  BookingStatus,
  ConversationMessage,
  ConversationRole,
  ConversationSummary,
} from "@/types/api";

interface ConversationDetailWorkspaceProps {
  apiBaseUrl: string;
  currentUserId: string;
  initialConversation: ConversationSummary;
  initialMessages: ConversationMessage[];
}

interface ConversationOverride {
  baseConversation: ConversationSummary;
  baseMessages: ConversationMessage[];
  conversation: ConversationSummary;
  messages: ConversationMessage[];
  loadError: string | null;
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

const CONVERSATION_REFRESH_ERROR_MESSAGE =
  "Unable to refresh this conversation from the local Mini-airbnb API. Check that the server is running and try again.";

const SEND_NETWORK_ERROR_MESSAGE =
  "Unable to send your message because the local Mini-airbnb API could not be reached. Check that the server is running and try again.";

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

function hasUnreadCounterpartMessages(
  conversation: ConversationSummary,
  messages: readonly ConversationMessage[],
  currentUserId: string,
): boolean {
  if (conversation.unread_count > 0) {
    return true;
  }
  return messages.some(
    (message) => message.sender_id !== currentUserId && message.read_at === null,
  );
}

export function ConversationDetailWorkspace({
  apiBaseUrl,
  currentUserId,
  initialConversation,
  initialMessages,
}: ConversationDetailWorkspaceProps) {
  const router = useRouter();
  const isHydrated = useHydrated();
  const [override, setOverride] = useState<ConversationOverride | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [draftBody, setDraftBody] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [sendFieldError, setSendFieldError] = useState<string | null>(null);
  const [sendBannerError, setSendBannerError] = useState<string | null>(null);
  const [sendStatusMessage, setSendStatusMessage] = useState<string | null>(
    null,
  );
  const [failedCoverSrc, setFailedCoverSrc] = useState<string | null>(null);

  const mountedRef = useRef(false);
  const pollInFlightRef = useRef(false);
  const manualRefreshLockRef = useRef(false);
  const manualRefreshSeqRef = useRef(0);
  const pollSeqRef = useRef(0);
  const pollAbortRef = useRef<AbortController | null>(null);
  const markReadLockRef = useRef(false);
  const markReadAbortRef = useRef<AbortController | null>(null);
  const sendLockRef = useRef(false);
  const sendAbortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const hasMatchingOverride =
    override !== null &&
    override.baseConversation === initialConversation &&
    override.baseMessages === initialMessages;
  const conversation = hasMatchingOverride
    ? override.conversation
    : initialConversation;
  const messages = hasMatchingOverride ? override.messages : initialMessages;
  const loadError = hasMatchingOverride ? override.loadError : null;

  const conversationId = initialConversation.id;

  const applyConversationUpdate = useCallback(
    (
      updater: (current: {
        conversation: ConversationSummary;
        messages: ConversationMessage[];
        loadError: string | null;
      }) => {
        conversation: ConversationSummary;
        messages: ConversationMessage[];
        loadError: string | null;
      },
    ) => {
      setOverride((prev) => {
        const current =
          prev !== null &&
          prev.baseConversation === initialConversation &&
          prev.baseMessages === initialMessages
            ? {
                conversation: prev.conversation,
                messages: prev.messages,
                loadError: prev.loadError,
              }
            : {
                conversation: initialConversation,
                messages: initialMessages,
                loadError: null,
              };
        const next = updater(current);
        return {
          baseConversation: initialConversation,
          baseMessages: initialMessages,
          conversation: next.conversation,
          messages: next.messages,
          loadError: next.loadError,
        };
      });
    },
    [initialConversation, initialMessages],
  );

  // Drop any in-flight background poll so older snapshots cannot overwrite a mutation.
  const invalidateBackgroundPoll = useCallback(() => {
    if (!manualRefreshLockRef.current && pollInFlightRef.current) {
      pollSeqRef.current += 1;
      pollAbortRef.current?.abort();
      pollAbortRef.current = null;
      pollInFlightRef.current = false;
    }
  }, []);

  const triggerMarkRead = useCallback(
    async (targetConversationId: string) => {
      if (markReadLockRef.current) {
        return;
      }

      markReadLockRef.current = true;
      const controller = new AbortController();
      markReadAbortRef.current = controller;

      try {
        const result = await markConversationRead(targetConversationId, {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        });

        if (!mountedRef.current || controller.signal.aborted) {
          return;
        }

        if (result.ok) {
          invalidateBackgroundPoll();
          const readTimestamp = result.data.read_at;
          applyConversationUpdate((current) => ({
            conversation: {
              ...current.conversation,
              unread_count: 0,
            },
            messages: current.messages.map((message) =>
              message.sender_id !== currentUserId && message.read_at === null
                ? { ...message, read_at: readTimestamp }
                : message,
            ),
            loadError: current.loadError,
          }));
          return;
        }

        if (
          result.kind === "api" &&
          (result.status === 401 ||
            result.status === 403 ||
            result.status === 404)
        ) {
          router.refresh();
        }
      } catch (error) {
        if (!isAbortError(error, controller.signal)) {
          // Leave unread state intact so the next successful poll can retry marking read.
        }
      } finally {
        if (markReadAbortRef.current === controller) {
          markReadAbortRef.current = null;
        }
        markReadLockRef.current = false;
      }
    },
    [
      apiBaseUrl,
      applyConversationUpdate,
      currentUserId,
      invalidateBackgroundPoll,
      router,
    ],
  );

  const loadConversation = useCallback(
    async (source: "poll" | "manual") => {
      if (source === "poll") {
        if (pollInFlightRef.current) {
          return;
        }
      } else {
        if (manualRefreshLockRef.current) {
          return;
        }
        // Cancel any in-flight background poll so manual refresh/retry runs immediately.
        pollAbortRef.current?.abort();
        manualRefreshLockRef.current = true;
        setIsRefreshing(true);
      }

      pollInFlightRef.current = true;
      const controller = new AbortController();
      pollAbortRef.current = controller;
      const seq = ++pollSeqRef.current;
      if (source === "manual") {
        manualRefreshSeqRef.current = seq;
      }

      try {
        const result = await fetchConversationDetail(conversationId, {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        });

        if (!mountedRef.current || seq !== pollSeqRef.current) {
          return;
        }

        if (result.ok) {
          const incomingConversation = result.data.conversation;
          const incomingMessages = result.data.messages;

          applyConversationUpdate((current) => ({
            conversation: incomingConversation,
            messages: mergeConversationMessages(
              current.messages,
              incomingMessages,
            ),
            loadError: null,
          }));

          if (
            hasUnreadCounterpartMessages(
              incomingConversation,
              incomingMessages,
              currentUserId,
            )
          ) {
            void triggerMarkRead(incomingConversation.id);
          }
          return;
        }

        if (
          result.kind === "api" &&
          (result.status === 401 ||
            result.status === 403 ||
            result.status === 404)
        ) {
          router.refresh();
          return;
        }

        applyConversationUpdate((current) => ({
          ...current,
          loadError: result.message,
        }));
      } catch (error) {
        if (
          !mountedRef.current ||
          isAbortError(error, controller.signal) ||
          seq !== pollSeqRef.current
        ) {
          return;
        }

        applyConversationUpdate((current) => ({
          ...current,
          loadError: CONVERSATION_REFRESH_ERROR_MESSAGE,
        }));
      } finally {
        if (seq === pollSeqRef.current) {
          pollInFlightRef.current = false;
          pollAbortRef.current = null;
        }
        if (
          source === "manual" &&
          manualRefreshSeqRef.current === seq &&
          mountedRef.current
        ) {
          manualRefreshLockRef.current = false;
          setIsRefreshing(false);
        }
      }
    },
    [
      apiBaseUrl,
      applyConversationUpdate,
      conversationId,
      currentUserId,
      router,
      triggerMarkRead,
    ],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pollSeqRef.current += 1;
      pollAbortRef.current?.abort();
      pollAbortRef.current = null;
      pollInFlightRef.current = false;
      manualRefreshLockRef.current = false;
      markReadAbortRef.current?.abort();
      markReadAbortRef.current = null;
      markReadLockRef.current = false;
      sendAbortRef.current?.abort();
      sendAbortRef.current = null;
      sendLockRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (
      !hasUnreadCounterpartMessages(
        initialConversation,
        initialMessages,
        currentUserId,
      )
    ) {
      return;
    }

    // Defer to a microtask so StrictMode cleanup cancels duplicate mount calls.
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        void triggerMarkRead(initialConversation.id);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [currentUserId, initialConversation, initialMessages, triggerMarkRead]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void loadConversation("poll");
    }, CONVERSATION_POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [loadConversation]);

  const submitMessage = useCallback(async () => {
    if (sendLockRef.current) {
      return;
    }

    setSendFieldError(null);
    setSendBannerError(null);
    setSendStatusMessage(null);

    const parsed = sendConversationMessageInputSchema.safeParse({
      body: draftBody,
    });
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      setSendFieldError(
        firstIssue?.message ??
          "Please enter a message between 1 and 2000 characters.",
      );
      textareaRef.current?.focus();
      return;
    }

    sendLockRef.current = true;
    setIsSending(true);

    const controller = new AbortController();
    sendAbortRef.current = controller;

    try {
      const result = await sendConversationMessage(
        conversationId,
        { body: parsed.data.body },
        {
          baseUrl: apiBaseUrl,
          signal: controller.signal,
        },
      );

      if (!mountedRef.current || controller.signal.aborted) {
        return;
      }

      if (result.ok) {
        invalidateBackgroundPoll();
        applyConversationUpdate((current) => ({
          conversation: result.data.conversation,
          messages: mergeConversationMessages(current.messages, [
            result.data.message,
          ]),
          loadError: current.loadError,
        }));
        setDraftBody("");
        setSendFieldError(null);
        setSendBannerError(null);
        setSendStatusMessage("Message sent.");
        requestAnimationFrame(() => {
          messagesEndRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "nearest",
          });
          textareaRef.current?.focus();
        });
        return;
      }

      if (
        result.kind === "api" &&
        (result.status === 401 ||
          result.status === 403 ||
          result.status === 404)
      ) {
        router.refresh();
        return;
      }

      if (result.kind === "api" && result.fieldErrors.body) {
        setSendFieldError(result.fieldErrors.body);
        textareaRef.current?.focus();
        return;
      }

      setSendBannerError(result.message);
    } catch (error) {
      if (!mountedRef.current || isAbortError(error, controller.signal)) {
        return;
      }

      setSendBannerError(SEND_NETWORK_ERROR_MESSAGE);
    } finally {
      if (sendAbortRef.current === controller) {
        sendAbortRef.current = null;
      }
      sendLockRef.current = false;
      if (mountedRef.current) {
        setIsSending(false);
      }
    }
  }, [
    apiBaseUrl,
    applyConversationUpdate,
    conversationId,
    draftBody,
    invalidateBackgroundPoll,
    router,
  ]);

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitMessage();
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void submitMessage();
    }
  }

  const coverSrc = resolveListingPhotoSrc(
    conversation.listing.cover_photo_url,
    apiBaseUrl,
  );
  const showCover = coverSrc !== null && failedCoverSrc !== coverSrc;
  const roleLabel = CONVERSATION_ROLE_LABELS[conversation.viewer_role];
  const roleBadgeClass = ROLE_BADGE_CLASSES[conversation.viewer_role];
  const bookingHref =
    conversation.booking === null
      ? null
      : conversation.viewer_role === "guest"
        ? `/trips/${conversation.booking.id}`
        : "/host/bookings";
  const bookingLinkLabel =
    conversation.viewer_role === "guest" ? "View trip" : "View host bookings";
  const isOverLimit = draftBody.length > MAX_MESSAGE_BODY_LENGTH;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/inbox"
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Back to Inbox
        </Link>

        <button
          type="button"
          onClick={() => {
            void loadConversation("manual");
          }}
          disabled={!isHydrated || isRefreshing}
          className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRefreshing ? "cursor-not-allowed opacity-60" : ""}`}
        >
          {isRefreshing ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      <section
        aria-labelledby="conversation-context-heading"
        className="overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-2xs"
      >
        <div className="flex flex-col sm:flex-row">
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
                  setFailedCoverSrc(coverSrc);
                }}
              />
            ) : (
              <div className="flex h-full min-h-32 items-center justify-center px-4 text-center text-xs font-medium text-ink-muted">
                No listing photo
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
            <div className="space-y-3">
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
              </div>

              <div className="space-y-1">
                <h1
                  id="conversation-context-heading"
                  className="break-words text-lg font-bold tracking-tight text-ink sm:text-xl"
                >
                  <Link
                    href={`/listings/${conversation.listing_id}`}
                    className="inline-block rounded-md py-1.5 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {conversation.listing.title}
                  </Link>
                </h1>
                <p className="break-words text-sm text-ink-muted">
                  {conversation.listing.neighborhood},{" "}
                  {conversation.listing.city}
                </p>
              </div>
            </div>

            {conversation.booking && bookingHref ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-semibold ${BOOKING_STATUS_BADGE_CLASSES[conversation.booking.status]}`}
                  >
                    {BOOKING_STATUS_LABELS[conversation.booking.status]}
                  </span>
                  <span className="font-medium text-ink">
                    {safeFormatIsoDate(conversation.booking.check_in)} –{" "}
                    {safeFormatIsoDate(conversation.booking.check_out)}
                  </span>
                </div>

                <Link
                  href={bookingHref}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {bookingLinkLabel}
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger-border bg-danger-surface p-4 text-sm text-danger sm:p-5"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">Unable to refresh messages</p>
            <p className="leading-relaxed">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadConversation("manual");
            }}
            disabled={!isHydrated || isRefreshing}
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRefreshing ? "cursor-not-allowed opacity-60" : ""}`}
          >
            {isRefreshing ? "Retrying..." : "Retry"}
          </button>
        </div>
      ) : null}

      <section
        aria-label="Message thread"
        className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-6"
      >
        {messages.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-sm font-semibold text-ink">No messages yet</p>
            <p className="mt-1 text-sm text-ink-muted">
              Send a message below to start the conversation with{" "}
              {conversation.counterpart.full_name}.
            </p>
          </div>
        ) : (
          <ol className="space-y-4">
            {messages.map((message) => {
              const isOwn = message.sender_id === currentUserId;
              const senderLabel = isOwn
                ? "You"
                : conversation.counterpart.full_name;
              const sentAtLabel = safeFormatUtcDateTime(message.created_at);

              return (
                <li
                  key={message.id}
                  className={`flex min-w-0 flex-col ${isOwn ? "items-end" : "items-start"}`}
                >
                  <div
                    className={
                      isOwn
                        ? "max-w-[85%] min-w-0 rounded-2xl rounded-br-sm bg-accent px-4 py-3 text-sm leading-relaxed text-accent-ink shadow-2xs sm:max-w-[75%]"
                        : "max-w-[85%] min-w-0 rounded-2xl rounded-bl-sm border border-border bg-surface px-4 py-3 text-sm leading-relaxed text-ink shadow-2xs sm:max-w-[75%]"
                    }
                  >
                    <p className="break-words whitespace-pre-wrap">
                      {message.body}
                    </p>
                  </div>
                  <p className="mt-1.5 flex flex-wrap items-center gap-1.5 px-1 text-xs text-ink-muted">
                    <span className="font-semibold text-ink">{senderLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{sentAtLabel}</span>
                    {isOwn && message.read_at !== null ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-success">Read</span>
                      </>
                    ) : null}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
        <div ref={messagesEndRef} />
      </section>

      <section
        aria-label="Send a message"
        className="rounded-2xl border border-border bg-surface-elevated p-4 sm:p-6"
      >
        <form onSubmit={handleFormSubmit} noValidate className="space-y-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label
                htmlFor="conversation-message-input"
                className="text-sm font-semibold text-ink"
              >
                Message
              </label>
              <span
                id="conversation-message-counter"
                className={`text-xs font-medium ${isOverLimit ? "text-danger" : "text-ink-muted"}`}
              >
                {draftBody.length} / {MAX_MESSAGE_BODY_LENGTH}
              </span>
            </div>

            <textarea
              ref={textareaRef}
              id="conversation-message-input"
              aria-label="Message"
              rows={3}
              value={draftBody}
              readOnly={isSending}
              onChange={(event) => {
                setDraftBody(event.target.value);
                if (sendFieldError) {
                  setSendFieldError(null);
                }
                if (sendStatusMessage) {
                  setSendStatusMessage(null);
                }
              }}
              onKeyDown={handleTextareaKeyDown}
              placeholder={`Write a message to ${conversation.counterpart.full_name}...`}
              aria-invalid={sendFieldError ? "true" : undefined}
              aria-describedby={
                sendFieldError
                  ? "conversation-message-error conversation-message-counter"
                  : "conversation-message-counter"
              }
              className={`w-full rounded-xl border bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${sendFieldError ? "border-danger-border" : "border-border"}`}
            />

            {sendFieldError ? (
              <p
                id="conversation-message-error"
                role="alert"
                className="text-sm font-medium text-danger"
              >
                {sendFieldError}
              </p>
            ) : null}
          </div>

          {sendBannerError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger-border bg-danger-surface p-3.5 text-sm text-danger"
            >
              <p className="min-w-0 flex-1 leading-relaxed">
                {sendBannerError}
              </p>
              <button
                type="button"
                onClick={() => {
                  void submitMessage();
                }}
                disabled={!isHydrated || isSending}
                className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSending ? "cursor-not-allowed opacity-60" : ""}`}
              >
                Retry
              </button>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p
              role="status"
              aria-live="polite"
              className="min-h-5 text-xs font-medium text-success"
            >
              {sendStatusMessage ?? ""}
            </p>

            <button
              type="submit"
              disabled={!isHydrated || isSending}
              className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSending ? "cursor-not-allowed opacity-60" : ""}`}
            >
              {isSending ? "Sending..." : "Send message"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
