"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UserAvatar } from "@/components/user-avatar";
import { extractZodFieldErrors } from "@/lib/api/auth";
import { isAbortError } from "@/lib/api/health";
import { resolveListingPhotoSrc } from "@/lib/api/listings";
import {
  MAX_HOST_REPLY_LENGTH,
  MAX_REVIEW_RATING,
  fetchHostReviews,
  replyToReview,
  replyToReviewInputSchema,
} from "@/lib/api/reviews";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { HostReviewItem } from "@/types/api";

export interface HostReviewsWorkspaceProps {
  apiBaseUrl: string;
  initialReviews: HostReviewItem[];
  initialError: string | null;
}

type HostReviewFilter = "all" | "needs_reply" | "replied";

interface HostReviewsOverride {
  baseReviews: HostReviewItem[];
  baseError: string | null;
  reviews: HostReviewItem[];
  error: string | null;
}

const LOAD_ERROR_MESSAGE =
  "Unable to load guest reviews from the local Mini-airbnb API. Check that the server is running and try again.";

const REPLY_NETWORK_ERROR_MESSAGE =
  "Unable to post your public reply to the local Mini-airbnb API. Check that the server is running and try again.";

const EMPTY_STATE_COPY: Readonly<
  Record<HostReviewFilter, { heading: string; body: string }>
> = {
  all: {
    heading: "No guest reviews yet",
    body: "Once guests complete a stay at one of your listings and submit a review, it will appear here.",
  },
  needs_reply: {
    heading: "All caught up",
    body: "Every guest review across your listings already has a public host response.",
  },
  replied: {
    heading: "No replied reviews yet",
    body: "Guest reviews that you have answered publicly will appear here.",
  },
};

const UTC_DISPLAY_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function formatUtcReviewDate(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return isoTimestamp;
  }

  return UTC_DISPLAY_DATE_FORMATTER.format(parsed);
}

function getTrimmedCodePointLength(value: string): number {
  return Array.from(value.trim()).length;
}

export function HostReviewsWorkspace({
  apiBaseUrl,
  initialReviews,
  initialError,
}: HostReviewsWorkspaceProps) {
  const router = useRouter();
  const isHydrated = useHydrated();

  const [override, setOverride] = useState<HostReviewsOverride | null>(null);
  const [activeFilter, setActiveFilter] = useState<HostReviewFilter>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusFocusCount, setStatusFocusCount] = useState(0);
  const [failedImageUrls, setFailedImageUrls] = useState<
    Readonly<Record<string, true>>
  >({});

  const [replyDrafts, setReplyDrafts] = useState<
    Readonly<Record<string, string>>
  >({});
  const [validationErrors, setValidationErrors] = useState<
    Readonly<Record<string, string>>
  >({});
  const [submitErrors, setSubmitErrors] = useState<
    Readonly<Record<string, string>>
  >({});
  const [submittingIds, setSubmittingIds] = useState<
    Readonly<Record<string, true>>
  >({});

  // Ref locks block same-render double clicks; sequence counters drop superseded responses.
  const refreshLockRef = useRef(false);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const refreshSeqRef = useRef(0);
  const replyLocksRef = useRef<Set<string>>(new Set());
  const replyAbortsRef = useRef<Map<string, AbortController>>(new Map());
  const replySeqsRef = useRef<Map<string, number>>(new Map());
  const allTabButtonRef = useRef<HTMLButtonElement | null>(null);
  const statusBannerRef = useRef<HTMLDivElement | null>(null);

  const hasMatchingOverride =
    override !== null &&
    override.baseReviews === initialReviews &&
    override.baseError === initialError;
  const reviews = hasMatchingOverride ? override.reviews : initialReviews;
  const loadError = hasMatchingOverride ? override.error : initialError;

  useEffect(() => {
    const replyAborts = replyAbortsRef.current;
    const replyLocks = replyLocksRef.current;
    const replySeqs = replySeqsRef.current;
    return () => {
      refreshSeqRef.current += 1;
      refreshAbortRef.current?.abort();
      refreshAbortRef.current = null;
      refreshLockRef.current = false;
      for (const controller of replyAborts.values()) {
        controller.abort();
      }
      replyAborts.clear();
      replyLocks.clear();
      replySeqs.clear();
    };
  }, []);

  useEffect(() => {
    // Move focus explicitly when a replied card leaves the Needs reply filter or form unmounts.
    if (statusFocusCount > 0) {
      statusBannerRef.current?.focus();
    }
  }, [statusFocusCount]);

  const counts = useMemo(() => {
    let needsReply = 0;
    let replied = 0;
    for (const review of reviews) {
      if (review.host_reply === null) {
        needsReply += 1;
      } else {
        replied += 1;
      }
    }
    return {
      all: reviews.length,
      needs_reply: needsReply,
      replied,
    };
  }, [reviews]);

  const visibleReviews = useMemo(() => {
    if (activeFilter === "needs_reply") {
      return reviews.filter((review) => review.host_reply === null);
    }
    if (activeFilter === "replied") {
      return reviews.filter((review) => review.host_reply !== null);
    }
    return reviews;
  }, [reviews, activeFilter]);

  const filterTabs: ReadonlyArray<{
    id: HostReviewFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: "All", count: counts.all },
    { id: "needs_reply", label: "Needs reply", count: counts.needs_reply },
    { id: "replied", label: "Replied", count: counts.replied },
  ];

  async function handleRefresh(): Promise<void> {
    if (refreshLockRef.current) {
      return;
    }

    refreshLockRef.current = true;
    setIsRefreshing(true);

    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    const seq = ++refreshSeqRef.current;

    try {
      const result = await fetchHostReviews({
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (seq !== refreshSeqRef.current) {
        return;
      }

      if (result.ok) {
        setOverride({
          baseReviews: initialReviews,
          baseError: initialError,
          reviews: result.data.reviews,
          error: null,
        });
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      setOverride((prev) => {
        const hasPrev =
          prev !== null &&
          prev.baseReviews === initialReviews &&
          prev.baseError === initialError;
        return {
          baseReviews: initialReviews,
          baseError: initialError,
          reviews: hasPrev ? prev.reviews : initialReviews,
          error: result.message,
        };
      });
    } catch (error) {
      if (
        isAbortError(error, controller.signal) ||
        seq !== refreshSeqRef.current
      ) {
        return;
      }

      setOverride((prev) => {
        const hasPrev =
          prev !== null &&
          prev.baseReviews === initialReviews &&
          prev.baseError === initialError;
        return {
          baseReviews: initialReviews,
          baseError: initialError,
          reviews: hasPrev ? prev.reviews : initialReviews,
          error: LOAD_ERROR_MESSAGE,
        };
      });
    } finally {
      if (refreshAbortRef.current === controller) {
        refreshAbortRef.current = null;
      }
      if (seq === refreshSeqRef.current) {
        refreshLockRef.current = false;
        setIsRefreshing(false);
      }
    }
  }

  async function handleSubmitReply(reviewId: string): Promise<void> {
    if (replyLocksRef.current.has(reviewId)) {
      return;
    }

    const rawReply = replyDrafts[reviewId] ?? "";
    const parsedInput = replyToReviewInputSchema.safeParse({
      host_reply: rawReply,
    });

    if (!parsedInput.success) {
      const zodErrors = extractZodFieldErrors(parsedInput.error);
      const message =
        zodErrors.host_reply ??
        parsedInput.error.issues[0]?.message ??
        "Enter a valid public reply.";
      setValidationErrors((prev) => ({ ...prev, [reviewId]: message }));
      setSubmitErrors((prev) => {
        if (!(reviewId in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[reviewId];
        return next;
      });
      return;
    }

    replyLocksRef.current.add(reviewId);
    replyAbortsRef.current.get(reviewId)?.abort();
    const controller = new AbortController();
    replyAbortsRef.current.set(reviewId, controller);
    const nextSeq = (replySeqsRef.current.get(reviewId) ?? 0) + 1;
    replySeqsRef.current.set(reviewId, nextSeq);

    setSubmittingIds((prev) => ({ ...prev, [reviewId]: true }));
    setValidationErrors((prev) => {
      if (!(reviewId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[reviewId];
      return next;
    });
    setSubmitErrors((prev) => {
      if (!(reviewId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[reviewId];
      return next;
    });

    try {
      const result = await replyToReview(reviewId, parsedInput.data, {
        baseUrl: apiBaseUrl,
        signal: controller.signal,
      });

      if (replySeqsRef.current.get(reviewId) !== nextSeq) {
        return;
      }

      if (result.ok) {
        // Cancel any older in-flight refresh so stale data cannot overwrite the posted reply.
        refreshSeqRef.current += 1;
        refreshAbortRef.current?.abort();
        refreshAbortRef.current = null;
        refreshLockRef.current = false;
        setIsRefreshing(false);

        const updatedReview = result.data.review;
        setOverride((prev) => {
          const hasPrev =
            prev !== null &&
            prev.baseReviews === initialReviews &&
            prev.baseError === initialError;
          const currentReviews = hasPrev ? prev.reviews : initialReviews;
          const currentError = hasPrev ? prev.error : initialError;

          return {
            baseReviews: initialReviews,
            baseError: initialError,
            reviews: currentReviews.map((item) =>
              item.id === updatedReview.id
                ? { ...item, ...updatedReview, listing: item.listing }
                : item,
            ),
            error: currentError,
          };
        });

        setReplyDrafts((prev) => {
          if (!(reviewId in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[reviewId];
          return next;
        });
        setStatusMessage("Public host response posted.");
        setStatusFocusCount((count) => count + 1);
        return;
      }

      if (result.kind === "api" && result.status === 401) {
        router.refresh();
        return;
      }

      if (result.kind === "api" && result.status === 400) {
        const hostReplyFieldError = result.fieldErrors.host_reply;
        if (hostReplyFieldError) {
          setValidationErrors((prev) => ({
            ...prev,
            [reviewId]: hostReplyFieldError,
          }));
        }
      }

      if (result.kind === "api" && result.status === 409) {
        setSubmitErrors((prev) => ({ ...prev, [reviewId]: result.message }));
        // Re-sync reviews when another tab or device already posted the public reply.
        void handleRefresh();
        return;
      }

      setSubmitErrors((prev) => ({ ...prev, [reviewId]: result.message }));
    } catch (error) {
      if (
        !isAbortError(error, controller.signal) &&
        replySeqsRef.current.get(reviewId) === nextSeq
      ) {
        setSubmitErrors((prev) => ({
          ...prev,
          [reviewId]: REPLY_NETWORK_ERROR_MESSAGE,
        }));
      }
    } finally {
      if (replyAbortsRef.current.get(reviewId) === controller) {
        replyAbortsRef.current.delete(reviewId);
      }
      if (replySeqsRef.current.get(reviewId) === nextSeq) {
        replyLocksRef.current.delete(reviewId);
        setSubmittingIds((prev) => {
          if (!(reviewId in prev)) {
            return prev;
          }
          const next = { ...prev };
          delete next[reviewId];
          return next;
        });
      }
    }
  }

  return (
    <section aria-label="Guest reviews for your listings" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter guest reviews"
          className="flex min-w-0 flex-wrap items-center gap-2"
        >
          {filterTabs.map((tab) => {
            const isActive = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                ref={tab.id === "all" ? allTabButtonRef : undefined}
                type="button"
                aria-pressed={isActive}
                disabled={!isHydrated}
                onClick={() => {
                  setActiveFilter(tab.id);
                }}
                className={
                  isActive
                    ? "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    : "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                }
              >
                <span>{tab.label}</span>
                <span
                  className={
                    isActive
                      ? "rounded-full bg-surface-elevated/20 px-2 py-0.5 text-xs font-semibold text-accent-ink"
                      : "rounded-full bg-surface-subtle px-2 py-0.5 text-xs font-semibold text-ink-muted"
                  }
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            void handleRefresh();
          }}
          disabled={!isHydrated || isRefreshing}
          className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRefreshing ? "cursor-not-allowed opacity-60" : ""}`}
        >
          {isRefreshing ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {statusMessage ? (
        <div
          ref={statusBannerRef}
          tabIndex={-1}
          role="status"
          className="rounded-2xl border border-success-border bg-success-surface p-4 text-sm font-medium text-success focus:outline-none sm:p-5"
        >
          {statusMessage}
        </div>
      ) : null}

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger-border bg-danger-surface p-4 text-sm text-danger sm:p-5"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">Unable to load guest reviews</p>
            <p className="leading-relaxed">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              void handleRefresh();
            }}
            disabled={!isHydrated || isRefreshing}
            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isRefreshing ? "cursor-not-allowed opacity-60" : ""}`}
          >
            {isRefreshing ? "Retrying..." : "Retry"}
          </button>
        </div>
      ) : null}

      {!loadError && visibleReviews.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface-elevated p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-ink">
            {EMPTY_STATE_COPY[activeFilter].heading}
          </h2>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-muted">
            {EMPTY_STATE_COPY[activeFilter].body}
          </p>
          <div className="mt-5">
            {activeFilter === "all" || reviews.length === 0 ? (
              <Link
                href="/host"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to Host Hub
              </Link>
            ) : (
              <button
                type="button"
                disabled={!isHydrated}
                onClick={() => {
                  setActiveFilter("all");
                  // Move focus explicitly because this button unmounts when switching back to All.
                  requestAnimationFrame(() => {
                    allTabButtonRef.current?.focus();
                  });
                }}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Show all reviews
              </button>
            )}
          </div>
        </div>
      ) : null}

      {visibleReviews.length > 0 ? (
        <ul className="space-y-4">
          {visibleReviews.map((review) => {
            const coverSrc = resolveListingPhotoSrc(
              review.listing.cover_photo_url,
              apiBaseUrl,
            );
            const showCover = coverSrc !== null && !failedImageUrls[coverSrc];
            const listingHref = `/listings/${encodeURIComponent(review.listing.id)}`;
            const isReplied = review.host_reply !== null;
            const draft = replyDrafts[review.id] ?? "";
            const trimmedLength = getTrimmedCodePointLength(draft);
            const isOverLimit = trimmedLength > MAX_HOST_REPLY_LENGTH;
            const validationError = validationErrors[review.id] ?? null;
            const submitError = submitErrors[review.id] ?? null;
            const isSubmitting = Boolean(submittingIds[review.id]);
            const textareaId = `host-review-reply-${review.id}`;
            const errorId = `host-review-reply-error-${review.id}`;

            return (
              <li key={review.id} className="min-w-0">
                <article
                  aria-label={`Review for ${review.listing.title} by ${review.guest.full_name}`}
                  className="space-y-4 rounded-2xl border border-border bg-surface-elevated p-5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-xl border border-border bg-surface-subtle">
                        {showCover ? (
                          <Image
                            src={coverSrc}
                            alt={review.listing.title}
                            fill
                            unoptimized
                            sizes="80px"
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
                          <div className="flex h-full w-full items-center justify-center px-1 text-center text-[10px] font-medium text-ink-muted">
                            No photo
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <h2 className="break-words text-base font-semibold leading-snug text-ink">
                          <Link
                            href={listingHref}
                            className="rounded-sm hover:text-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          >
                            {review.listing.title}
                          </Link>
                        </h2>
                        <p className="break-words text-xs text-ink-muted">
                          {review.listing.neighborhood}, {review.listing.city}
                        </p>
                      </div>
                    </div>

                    <span
                      className={
                        isReplied
                          ? "inline-flex shrink-0 items-center rounded-full border border-success-border bg-success-surface px-3 py-1 text-xs font-semibold text-success"
                          : "inline-flex shrink-0 items-center rounded-full border border-warning-border bg-warning-surface px-3 py-1 text-xs font-semibold text-warning"
                      }
                    >
                      {isReplied ? "Replied" : "Needs reply"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <UserAvatar
                        fullName={review.guest.full_name}
                        avatarUrl={review.guest.avatar_url}
                        apiBaseUrl={apiBaseUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-ink">
                          {review.guest.full_name}
                        </p>
                        <p className="text-xs text-ink-muted">
                          Reviewed {formatUtcReviewDate(review.created_at)}
                        </p>
                      </div>
                    </div>

                    <span
                      aria-label={`Rated ${review.rating} out of ${MAX_REVIEW_RATING} stars`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-ink"
                    >
                      <span aria-hidden="true" className="text-accent">
                        {"★".repeat(review.rating)}
                      </span>
                      <span>
                        {review.rating} / {MAX_REVIEW_RATING}
                      </span>
                    </span>
                  </div>

                  <p className="whitespace-pre-line break-words text-sm leading-relaxed text-ink">
                    {review.comment}
                  </p>

                  {review.host_reply ? (
                    <div className="space-y-1.5 rounded-xl border border-border border-l-4 border-l-accent bg-surface p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-accent">
                          Host response
                        </p>
                        {review.host_replied_at ? (
                          <p className="text-xs text-ink-muted">
                            {formatUtcReviewDate(review.host_replied_at)}
                          </p>
                        ) : null}
                      </div>
                      <p className="whitespace-pre-line break-words text-sm leading-relaxed text-ink">
                        {review.host_reply}
                      </p>
                    </div>
                  ) : (
                    <form
                      noValidate
                      onSubmit={(event) => {
                        event.preventDefault();
                        void handleSubmitReply(review.id);
                      }}
                      className="space-y-3 border-t border-border pt-4"
                    >
                      {submitError ? (
                        <div
                          role="alert"
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger-border bg-danger-surface p-3.5 text-xs text-danger"
                        >
                          <p className="min-w-0 flex-1 leading-relaxed">
                            {submitError}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              void handleSubmitReply(review.id);
                            }}
                            disabled={!isHydrated || isSubmitting}
                            className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-danger transition-colors hover:bg-danger-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSubmitting ? "cursor-not-allowed opacity-60" : ""}`}
                          >
                            {isSubmitting ? "Retrying..." : "Retry"}
                          </button>
                        </div>
                      ) : null}

                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor={textareaId}
                            className="text-xs font-semibold text-ink"
                          >
                            Public reply
                          </label>
                          <span
                            className={
                              isOverLimit
                                ? "text-xs font-semibold text-danger"
                                : "text-xs text-ink-muted"
                            }
                          >
                            {trimmedLength} / {MAX_HOST_REPLY_LENGTH}
                          </span>
                        </div>

                        {/* Omit HTML maxLength so over-limit inline validation can be verified cleanly. */}
                        <textarea
                          id={textareaId}
                          name="host_reply"
                          rows={3}
                          value={draft}
                          disabled={isSubmitting}
                          onChange={(event) => {
                            const nextValue = event.target.value;
                            setReplyDrafts((prev) => ({
                              ...prev,
                              [review.id]: nextValue,
                            }));
                            if (validationErrors[review.id]) {
                              setValidationErrors((prev) => {
                                const next = { ...prev };
                                delete next[review.id];
                                return next;
                              });
                            }
                            if (submitErrors[review.id]) {
                              setSubmitErrors((prev) => {
                                const next = { ...prev };
                                delete next[review.id];
                                return next;
                              });
                            }
                          }}
                          placeholder="Thank your guest or add helpful context for future travelers."
                          aria-invalid={Boolean(validationError || isOverLimit)}
                          aria-describedby={
                            validationError ? errorId : undefined
                          }
                          className="w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                        />

                        {validationError ? (
                          <p
                            id={errorId}
                            role="alert"
                            className="text-xs font-medium text-danger"
                          >
                            {validationError}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-xs text-ink-muted">
                          Replies are public and can only be posted once.
                        </p>
                        <button
                          type="submit"
                          disabled={!isHydrated || isSubmitting}
                          className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${isSubmitting ? "cursor-not-allowed opacity-60" : ""}`}
                        >
                          {isSubmitting
                            ? "Posting reply..."
                            : "Post public reply"}
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
